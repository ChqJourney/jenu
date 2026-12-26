# S3 LLM 链路审查报告（2026-12-12）

> 全量代码 Review 第四阶段。**只读，未改动任何代码。**
> 范围：`llm_proxy.rs`(1,957) / `web_tools.rs`(249)，合计 2,206 行；连带核查 `lib.rs` 中 `stored_key_base_url_allowed` / `same_url_origin` / `AppState.cancel_tokens`，以及前端 `services/llm.ts` / `hooks/useStreaming.ts` / `hooks/usePersistence.ts` 中与"流式取消 / token 消耗"直接相关的部分。
> 判据：凡写入"已核实"的结论，均有 `file:line` 证据；涉及 Tauri 内部语义的结论，附 `tauri-2.12.5` 源码行号。

## 0. 结论摘要

| 维度             | 评价                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------- |
| API Key 不出后端 | **成立**：webview 拿不到 key，`test_connection` 有 origin 门禁                                    |
| Base URL 安全    | https 强制 + localhost 例外，**但恢复备份可绕过 origin 门禁**                                     |
| SSE 解析健壮性   | 字节级缓冲、多字节字符、tool_call 累积都做对了；**但存在两处无上限分配**                          |
| 取消机制         | 设计到位（`select!` 竞争 + 逐 chunk 超时），**但 TTFB 阶段完全失效，且有竞态**                    |
| 错误分类         | 401 已防 key 回显，**其余状态仍原样回显 provider body**                                           |
| 测试             | 40 个测试质量高（含多字节切分、停滞取消、tool_call 合并），**但 send 失败路径在测试架构上不可测** |

**本阶段评级：B（取消与解析的主干设计正确，但有 1 条可远程触发的崩溃、1 条对既有 backlog 结论的修正、1 条安全门禁绕过）**

- P1 × 2：S3-1 `tool_call.index` 无上限可致进程 abort、S3-2 `docs/BACKLOG.md` 第 1 项的机制描述与修复方向均需修正
- P2 × 6：S3-3 TTFB 无超时且不可取消、S3-4 取消竞态导致白烧 token、S3-5 `cancel_tokens` 泄漏、S3-6 恢复备份绕过 Base URL 门禁、S3-7 非 401 状态原样回显 provider body、S3-8 测试架构使 send 失败不可测
- P3 × 7：S3-9 ~ S3-15

## 1. P1 问题

### S3-1 · 缺陷 / 安全 · `tool_call.index` 无上限校验，单条畸形 SSE 可致进程 abort

**位置**：`llm_proxy.rs:682-686`

```rust
let index = tc.get("index").and_then(|i| i.as_u64()).unwrap_or(0) as usize;
if accumulators.len() <= index {
    accumulators.resize_with(index + 1, ToolCallAcc::default);   // ← 无上限
}
let acc = &mut accumulators[index];
```

`index` 直接来自**上游 provider 的 SSE 响应**，无任何范围校验。`ToolCallAcc` 是 4 个 `String`（96 字节）：

| provider 返回的 index | 后果                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------- |
| `1_000_000`           | 分配 ~96 MB，单次请求即吃掉大量内存                                                     |
| `1_000_000_000`       | 尝试分配 ~96 GB → `handle_alloc_error` → **进程 abort**（非 unwind，无法被 tokio 捕获） |
| `u64::MAX`            | release 下 `index + 1` 回绕为 0 → 随后 `accumulators[index]` 越界 panic                 |

**触发面**：base_url 由用户配置（含 custom 平台 / 本地代理网关），任何能返回 SSE 字节流的上游都能触发——包括被劫持的代理、配置错误指向的第三方服务、以及 provider 自身的序列化缺陷。正常 provider 只用 0..n，所以日常不会遇到，但这是**网络输入直达内存分配**的路径。

同一类问题还有 `buffer`（`:916`、`:953`）：服务端若持续吐数据而不含 `\n`，`buffer.extend_from_slice` 无上限增长（`:953`），只在出现换行时才消费（`:957-959`）。

**修复方向**：`index` 加上限（如 `> 32` 直接丢弃该条目并记 warn）；`buffer` 加单行上限（如 1 MB，超限即报错断流）。

### S3-2 · 修正 · `docs/BACKLOG.md` 第 1 项的机制描述与修复方向都不成立（需重写）

**原条目**："webview 刷新/关闭/前端主动放弃后，Channel receiver 已 drop，`send` 持续失败但后端无感知……修复方向：在 SSE 解析/泵送循环中检测 `send` 返回 `Err`，直接终止循环并走 cleanup。"

**核实结果（`tauri-2.12.5` 源码）**：

| 事实                                                                                             | 证据                                         |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------- |
| `Channel::send` = 调用 `on_message` 闭包                                                         | `src/ipc/channel.rs:458-464`                 |
| 小载荷（JSON < 8192B）走 `webview.eval(...)`                                                     | `src/ipc/channel.rs:295-300`                 |
| 大载荷入 `ChannelDataIpcQueue` 后 eval；**webview 未注册时直接 `return Ok(())`**                 | `src/ipc/channel.rs:309-318`                 |
| `eval` 是否成功**只取决于 webview 是否存活**，与 JS 侧是否还持有该回调无关（JS 异常不回传 Rust） | `webview.eval` → `wry::evaluate_script` 语义 |

因此：

1. **"Channel receiver 已 drop → send 持续失败"在 Tauri 2 下不成立**。JS 侧丢弃 channel / 覆盖 `onmessage` / 组件卸载，`send` 依然返回 `Ok`——数据被 eval 进页面后无人接收而已。
2. `send` 真正返回 `Err` 的场景只有：**webview 已销毁**（窗口关闭 / webview 重建）或序列化失败。
3. 所以原条目的**修复方向（检测 `send` 的 `Err`）无法覆盖主要场景**——"前端放弃但后端无感知"这条路径上根本没有 `Err` 可检测。

**实际风险面重新界定**：

| 场景                                       | 后端行为                                    | token 消耗                             |
| ------------------------------------------ | ------------------------------------------- | -------------------------------------- |
| 前端放弃（channel 无人接收），webview 存活 | `send` 恒 `Ok`，流跑到自然结束              | **全额白烧**                           |
| webview 销毁（关窗）                       | `send` 返回 `Err` 被 `let _ =` 吞掉，流继续 | 白烧，但本应用关窗即进程退出，实际有界 |
| 前端调 `cancel_chat_completions`           | 标志置位，下一个 chunk 边界退出             | 正常                                   |

**结论**：条目应重写为"前端放弃流式消费后后端无感知（`send` 无 `Err` 可检测），需前端在放弃时**必须**调用 `cancel_chat_completions`"，并把修复方向改为"前端所有放弃路径都要 cancel + 后端在 `send` 返回 `Err` 时终止（覆盖 webview 销毁场景）"。现状前端只在 `AbortSignal` 触发时 cancel（`llm.ts:148-154`），见 S3-4 / S3-9。

## 2. P2 问题

### S3-3 · 边界 · TTFB 阶段既无超时也无法取消，"停止"按钮在该阶段完全无效

**位置**：`llm_proxy.rs:32-37`（client 只设 `connect_timeout`）、`:827-834`（`.send().await` 无超时包裹）、`:865`（pump 在响应头到达后才进入）

- `build_http_client`（`:32-37`）只设 `connect_timeout(30s)`，**不设总超时**（这是 M-B4 为思考型模型长流式做的有意改动，注释 `:25-28` 说明合理）。
- 但 `client.post(...).send().await`（`:827-834`）等待的是**响应头**，属于 TTFB 阶段，**没有任何超时包裹**。服务端接受连接后永不响应 → 该 future 永久挂起。
- 取消标志只在 `pump_sse_stream` 内被轮询（`:920`），而 pump 在 `send()` 返回后才进入（`:865`）。**TTFB 期间取消标志无人检查**。

**影响**：思考型模型 / 排队场景下 TTFB 可达数十秒，此期间点"停止"完全无响应；上游挂死时后端任务、连接、`cancel_tokens` 条目永久驻留。前端侧 `onAbort` 会 `markFinished`（`llm.ts:152`），所以 UI 能解除阻塞，但后端资源不释放。

**修复方向**：把 `send()` 包进 `tokio::time::timeout`（如 120s），并让取消标志与 `send()` 竞争（`select!`），取消时直接 drop 请求。

### S3-4 · 逻辑 · 取消存在竞态：cancel 先到则静默丢失，流照常跑完

**位置**：`llm_proxy.rs:1009-1022`（cancel 只在 map 命中时置位，未命中静默 `Ok`）、`:734-740`（注册发生在命令任务开头）

```rust
if let Some(flag) = map.get(&request_id) {
    flag.store(true, Ordering::Relaxed);
}
Ok(())     // ← 未命中也返回成功，前端无从得知取消丢失
```

前端 `onAbort`（`llm.ts:148-153`）在 abort 时立即 `invoke("cancel_chat_completions")`，但两个 invoke 是**独立消息**，顺序不保证。若 cancel 早于 `chat_completions_stream` 注册（`:734-740`）到达，取消被静默丢弃，**后端照常跑完整条流**——前端 generator 已退出，无人消费，正是 S3-2 描述的全额白烧场景。

**修复方向**：`cancel_tokens` 改为"墓碑"语义（记录已取消的 request_id，命令启动时检查并立即返回），或让前端在 invoke 返回后再注册 abort 监听。

### S3-5 · 缺陷 · `cancel_tokens` 在多条早退路径上泄漏

**位置**：`llm_proxy.rs:745-749`（`cleanup` 闭包）、`:752`、`:754-756`、`:825`

`cleanup()` 是手工调用的闭包，以下路径**不经过它**：

| 路径                                  | 代码                     |
| ------------------------------------- | ------------------------ |
| `app_data_dir` 失败                   | `:752` `?` 直接返回      |
| 设置加载失败（spawn_blocking / 解析） | `:754-756` `??` 直接返回 |
| `build_http_client` 失败              | `:825` `?` 直接返回      |
| pump 内 panic（如 S3-1 的越界）       | 闭包不执行               |

`requestId` 是 UUID（`llm.ts:57-60`），条目永不复用 → `HashMap` 只增不减。

**影响**：单条 ~100 字节，绝对量级不大，但属于"每次失败都留下永久垃圾"的结构性问题；配合 S3-3 的永久挂起（条目永久驻留）与 S3-1 的 panic（条目泄漏），三条路径叠加。

**修复方向**：改用 RAII guard（`struct CancelGuard(Arc<Mutex<HashMap>>, String)`，`Drop` 时移除），覆盖所有早退与 panic。

### S3-6 · 安全 · 恢复备份可绕过"更换 Base URL 需重新输入 Key"，把已存 Key 发往备份指定的端点

**位置**：`lib.rs:1333-1334`（威胁模型声明）、`:1736`（`save_settings_with_storage` 门禁）、`llm_proxy.rs:1056`（`test_connection` 门禁）、`backup.rs:412-423`（恢复只清 JSON 里的 apiKey）、`llm_proxy.rs:758` + `:790`（chat 直接配对 settings.base_url 与 keyring key）

`lib.rs:1333-1334` 明确写下威胁模型："否则被污染的 webview 可以先改 Base URL，再借后端代理把 Key 发到任意主机"。该门禁只在两处生效：`save_settings_with_storage` 与 `test_connection` 的 key 回退分支。

**恢复路径完全不经过门禁**：`restore_backup` 直接把备份里的 `settings.json` 写到 AppData（只把 `llm.apiKey` 字段置空，**不动 keyring**），前端随后 `relaunch()`（`SettingsModal.tsx:362`）。重启后 `chat_completions_stream` 用**恢复出来的 base_url**（`:758`）配**keyring 里原有的 key**（`:790`），不做任何 origin 校验。

**触发条件**：用户恢复一份来源不完全可信的备份（他人分享的备份文件、共享机器、攻击者发送的"Jenu 备份"）。恢复后第一次提问就会把真实 Key 发到备份里指定的 https 端点。

**修复方向**：恢复成功后清空所有平台的 keyring 条目并要求重新输入（与"备份不含 Key"的设计一致）；或在 `chat_completions_stream` 启动时按 `stored_key_base_url_allowed` 复核一次。

### S3-7 · 安全 · 非 401 状态原样回显 provider body，可能把 Key 带进前端与日志

**位置**：`llm_proxy.rs:490-503`（404）、`:509-523`（400）、`:530-533`（Unknown）、`web_tools.rs:83-89`

代码自己在 401 分支写明原因（`:486-488`）：

> Never echo the provider's raw 401 body: some services (e.g. DeepSeek) include the API key in the error message.

但其余分支仍把原始 body 透传：

- `LlmError::Unknown { status, body: body_trimmed.to_string() }`（`:498-501`、`:519-522`、`:530-533`）——**整个 body**；
- `extract_error_message`（`:538-556`）取 `error.message` / `message` 原样返回（`:491`、`:506`、`:510`、`:527`）；
- `web_tools.rs:83-89` 对未列举状态回显 `body[..200]`（若 200 不是字符边界，`get` 返回 `None` → `unwrap_or(body)` → **回显整个 body**）。

若某 provider 在 400/404 的错误消息里带上 key（与 401 同源的可能性存在），key 会进入前端 state、可能被持久化进会话，并随 `warn` 日志落盘（`llm.ts:198-200`）。

**修复方向**：统一走"只取结构化 message + 长度截断 + 敏感串脱敏"的路径；`Unknown.body` 也截断到固定长度。

### S3-8 · 规范 · 测试架构使 `send` 失败路径不可测

**位置**：`llm_proxy.rs:1711-1725`

```rust
let channel = Channel::new(move |body| {
    ...
    Ok(())          // ← 恒返回 Ok
});
```

所有 pump / parse 测试共用这个恒成功的 channel，因此 `on_event.send` 的 `Err` 分支**在测试中永远不可达**。S3-2 涉及的"send 失败是否被吞"既无测试，也无法用现有 helper 写测试。

**修复方向**：`test_channel` 接受一个可注入的失败策略（如"第 N 次 send 后返回 Err"），并补一条"send 失败即终止泵送"的测试——即使按 S3-2 的结论它只覆盖 webview 销毁场景，也应把这条契约钉住。

## 3. P3 问题

### S3-9 · 逻辑 · 前端只在 `AbortSignal` 触发时 cancel，generator 提前退出不 cancel

`useStreaming.ts:81` 的 `case "error": ... return;` 会在 for-await 内直接 return，触发 generator 的 `finally`（`llm.ts:206-208`，只移除 abort 监听）而**不调用 cancel**。当前所有 `error` 事件都对应后端已终止的路径（`parse_sse_line:608` → `Ok(false)` → Done；HTTP 错误 / 网络错误 → 命令已 return），所以暂不构成白烧；但这是一条**依赖后端实现细节的隐式契约**——一旦后端新增"发 Error 后继续流"的路径，前端就会静默白烧。建议 `finally` 里无条件 cancel。

### S3-10 · 规范 · SSE 解析的三处规范/兼容缺口

| 缺口                                               | 位置                               | 影响                                          |
| -------------------------------------------------- | ---------------------------------- | --------------------------------------------- |
| 只认 `"data: "`（带空格），`data:{...}` 被静默忽略 | `:591`                             | 部分 provider 整个流被当作空流                |
| 不合并同一事件的多个 `data:` 行（SSE 规范允许）    | `:964` 逐行独立解析                | 多行 data 事件的 JSON 必然解析失败 → 静默跳过 |
| 畸形行静默跳过                                     | `:598` `Err(_) => return Ok(true)` | 流损坏时内容静默丢失，无任何日志              |

另外 `parse_sse_line` 的签名是 `Result<bool, String>`，但函数体**从不返回 `Err`**（`Err(` 在 578-719 区间内无匹配），调用方 `:972-974` 的 `log::warn!("SSE parse error")` 是死分支。

### S3-11 · 冗余 · `LlmError::StreamInterrupted.partial_content` 恒为空串

`:928-932` 取消时发送 `partial_content: String::new()`。前端靠已收到的 chunk 自行拼接，该字段无信息量却让前端需要额外分支判断。建议移除字段或真正填入已累积内容。

### S3-12 · 缺陷 · 流错误/超时路径不 flush 已累积的 tool_calls

`pump_sse_stream` 只在 `None`（流正常结束，`:999`）与 `[DONE]`（`:588`）时 flush；`Some(Err(e))`（`:982-989`）与读超时（`:940-948`）直接 return，已累积的 tool_call 片段被静默丢弃。模型侧表现为"工具调用凭空消失"。

### S3-13 · 安全 / 规范 · `base_url` 若含 userinfo 会被明文写进日志

`:823` `log::info!("llmRequestStarted: model={} url={}", model, base_url)`。`validate_base_url_scheme`（`:42-53`）不拒绝 `https://user:pass@host` 形式的 URL，凭据会进日志文件（`logs/` 保留 3 个文件）。`web_tools.rs:173-179` 刻意只记 host，是正确做法，建议 `llm_proxy` 对齐。

### S3-14 · 边界 · `web_tools` 缺少长度与预算约束

- `web_tools_search`（`web_tools.rs:139-142`）只校验非空，**不校验长度**；工具 schema 声明 1-128 字符（`llm_proxy.rs:455`），后端不 enforce。
- `web_tools_fetch` 返回**完整页面 JSON**给前端（`:182`），无大小上限；截断只在前端做。
- 按次计费调用**无单会话预算**：agent loop 有轮次上限（`usePersistence.ts:1170-1171`，默认 5，UI 上限 200），但每轮可发起多次 `web_search` / `web_fetch`，`maxToolRounds=200` 时单次提问的计费调用量无上界。

### S3-15 · 规范 · `StreamParams.authorized_file_hashes` 是死字段

`:219-220` `#[allow(dead_code)] // reserved for future tool-call file_hash whitelist`。工具执行完全在前端（`services/pdfTools.ts`），后端不校验 `file_hash` 是否在授权集合内。当前架构下后端校验意义有限（webview 本身即可读文档），但字段留着会让人误以为存在后端授权。记录以免后续 review 误判。

## 4. 已核实成立、无问题的部分

| 检查项                     | 证据                                                                                                                                                   | 结论                                |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------- |
| API Key 不进 webview       | `chat_completions_stream:790` 从 `state.api_key_storage` 读；`test_connection` 只在 `stored_key_base_url_allowed` 通过后回退用已存 key（`:1056`）      | ✅                                  |
| Base URL 强制加密          | `:42-53`：https 放行，http 仅 localhost/127.0.0.1/::1；4 个测试覆盖（含 `localhost.evil.com` 形态）                                                    | ✅                                  |
| origin 门禁逻辑            | `lib.rs:1327-1362`：scheme + host + port 三元组；8 个官方端点硬编码白名单；custom 平台要求同平台同源                                                   | ✅ 实现正确（绕过路径见 S3-6）      |
| 401 不回显 body            | `llm_proxy.rs:485-489`、`web_tools.rs:76-78`（含测试 `:231-236`）                                                                                      | ✅                                  |
| 多字节字符跨 chunk         | `:913-916` + `:955-961`：字节级缓冲，等完整行再解码                                                                                                    | ✅ 有回归测试（`:1888-1917`）       |
| 停滞连接兜底               | `:921` 逐 chunk 300s 超时 + `:940-948` 报错退出；`select!` 让取消与 `stream.next()` 竞争（`:924-936`）                                                 | ✅ 设计正确（TTFB 缺口见 S3-3）     |
| tool_call 分片合并         | `:676-714` 按 index 累积、任意非空 `finish_reason` 即 flush、流结束兜底 flush（`:996-999`）                                                            | ✅ 3 个测试覆盖（含并行 tool_call） |
| 取消不显示为错误           | 取消路径发 `StreamInterrupted`（`:928-932`），前端按 `signal.aborted` 判定                                                                             | ✅                                  |
| 思考模式参数兼容           | `:287-289` + `:316-330`：GLM-5.3 系列省略 disabled；4 个测试覆盖三种模式                                                                               | ✅                                  |
| 工具集独立门控             | `:332-347`：文档工具 / 视觉工具 / 联网工具三组独立开关，任一非空才下发 `tools`                                                                         | ✅ 5 个测试覆盖组合                 |
| wire 格式                  | `:232-283`：tool 消息不带 `name`、assistant tool_calls 发空 content、content 支持 string / parts 透传                                                  | ✅ 3 个测试覆盖                     |
| 错误分类                   | `:482-535`：401/404/429/400(context length)/5xx 分流；`extract_error_message` 兼容两种 JSON 形态                                                       | ✅ 6 个测试覆盖                     |
| `test_connection` 有总超时 | `:1120-1123` 30s（与流式不同，这里是刻意的）                                                                                                           | ✅                                  |
| `web_tools` 无本地 SSRF    | 抓取由 DeepSeek 服务端执行，`validate_fetch_url`（`web_tools.rs:49-70`）只做 scheme / host / 凭据 / 长度校验——**本地不发起请求**，故无需内网地址黑名单 | ✅ 判定正确，非缺陷                 |
| `web_tools` 401 不回显     | `web_tools.rs:76-78` + 测试 `:231-236`                                                                                                                 | ✅                                  |

## 5. 本阶段未做的事

- 未逐行审查 agent loop 的工具调度、证据链、引用生成（`usePersistence.ts` 2,910 行）——属 S6。
- 未审查 `services/llm.ts` 的 prompt 组装、`buildApiMessages`、图片 hydrate——属 S5。
- 未审查 `memory.rs`（记忆卡片持久化）——不在本阶段范围。
- 未发起任何真实 LLM 请求；未修改任何代码。

## 6. 建议的下一步

1. **S3-1 建议优先修**：一行上限校验即可消除一条"网络输入 → 进程 abort"的路径，成本极低。
2. **S3-2 需要你先确认**：它改写的是 `docs/BACKLOG.md` 里一条挂了两个月的老结论。是否按本报告的核实结果重写该条目（机制描述 + 修复方向都要改）？
3. S3-3 / S3-4 / S3-5 同属"取消与生命周期"，建议合并为一个变更（`send()` 包超时 + 取消与 TTFB 竞争 + RAII cleanup + 墓碑式取消），改动集中在 `chat_completions_stream` 与 `cancel_chat_completions` 两个函数。
4. S3-6 涉及恢复流程的语义变化（恢复后需重新输入 Key），属于行为变更，建议单独决策。
5. S3-7 建议与 S2 的日志脱敏一起做，统一"provider 原始 body 不进前端/日志"的原则。
