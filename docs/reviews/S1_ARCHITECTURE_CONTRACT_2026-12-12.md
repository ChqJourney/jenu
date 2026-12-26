# S1 架构与契约对账报告（2026-12-12）

> 全量代码 Review 第二阶段。**只读，未改动任何代码。**
> 范围：① Tauri IPC 契约面（命令 / 权限 / CSP / 网络面）；② `AGENTS.md`（692 行 / 81KB）与实际代码的漂移对账。
> 判据：凡写入"已核实"的结论，均有命令输出或 `file:line` 证据。

## 1. IPC 契约矩阵

### 1.1 命令对齐：46 / 46，完全匹配

| 方向                          | 数量  | 结论                                           |
| ----------------------------- | ----- | ---------------------------------------------- |
| Rust `generate_handler!` 注册 | 46    | —                                              |
| 前端 `invoke("...")` 实际调用 | 46    | —                                              |
| 前端调用但后端未注册          | **0** | ✅                                             |
| 后端注册但前端未调用          | **0** | ✅                                             |
| `AGENTS.md` §6.1 已记录       | 46    | ✅ 无遗漏（其中 8 个以分组形式书写，未带括号） |

命令分布：`lib.rs` 36 个、`memory.rs` 5 个、`llm_proxy.rs` 3 个、`web_tools.rs` 2 个（合计 46）。`lib.rs` 另有 `validate_open_url` 等内部校验函数，非命令。

### 1.2 权限清单 vs 实际使用

`src-tauri/capabilities/default.json` 共 17 条权限。逐条核对前端实际调用：

| 权限                                | 实际使用点                                                                    | 结论       |
| ----------------------------------- | ----------------------------------------------------------------------------- | ---------- |
| `core:default`                      | `getVersion` / `listen` / `getCurrentWebview` / window getters                | ✅         |
| `dialog:default`                    | 15 处 `@tauri-apps/plugin-dialog`                                             | ✅         |
| `log:default`                       | `services/logs.ts`                                                            | ✅         |
| `updater:default`                   | `services/updater.ts`                                                         | ✅         |
| `process:default`                   | `relaunch`（SettingsModal / updater）                                         | ✅         |
| `core:window:allow-start-dragging`  | TitleBar `data-tauri-drag-region`                                             | ✅         |
| `core:window:allow-minimize`        | `TitleBar.tsx:66` `win.minimize()`                                            | ✅         |
| `core:window:allow-toggle-maximize` | `TitleBar.tsx:71-72`                                                          | ✅         |
| `core:window:allow-unmaximize`      | `TitleBar.tsx:72`                                                             | ✅         |
| `core:window:allow-is-maximized`    | `TitleBar.tsx:46`                                                             | ✅         |
| `core:window:allow-close`           | `TitleBar.tsx:76`                                                             | ✅         |
| `core:window:allow-destroy`         | `App.tsx:843` `win.destroy()`                                                 | ✅         |
| `core:window:allow-maximize`        | **无**（前端只用 `toggleMaximize`）                                           | ⚠️ 未使用  |
| `core:window:allow-unminimize`      | **无**（`unminimize` 只在 Rust 侧 `lib.rs:192` 调用，不经 IPC，不需要该权限） | ⚠️ 未使用  |
| `shell:default`                     | **完全未使用**                                                                | ⚠️ 见 S1-2 |

### 1.3 网络面：webview 零外联（设计成立）

- 前端唯一的 `fetch` 是 `SettingsModal.tsx:244` 的 `fetch("/LICENSE.txt")`（本地资源）。
- 无 `XMLHttpRequest` / `WebSocket` / `EventSource`；无任何 CDN 资源引用（字体为本地 woff2：Inter / JetBrains Mono；KaTeX CSS 由 Vite 打包）。
- LLM 流量、联网搜索/抓取全部经 Rust（`llm_proxy.rs` / `web_tools.rs`），API Key 不进 webview。
- CSP（`tauri.conf.json`）：`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' http://localhost:* http://127.0.0.1:*; font-src 'self'; object-src 'none'; frame-ancestors 'none'`
  - 与 `AGENTS.md` §9 的描述一致 ✅
  - pdfjs worker 经 `import("pdfjs-dist/build/pdf.worker.min.mjs?url")` 加载为同源资源，未被 CSP 阻断 ✅
  - `connect-src` 放行 localhost 任意端口：dev HMR 需要；生产包中仍保留，属可收紧项（S1-5）

## 2. 发现清单

### S1-1 · P2 · 两条窗口权限未被使用

- 位置：`src-tauri/capabilities/default.json`
- `core:window:allow-maximize`、`core:window:allow-unminimize` 无任何前端调用点。
- 影响：最小权限原则上的冗余；单独看风险很低（仅窗口状态变更），但与 S1-2 合并处理更干净。

### S1-2 · P2 · `shell` 插件整体未使用，但已注册并授权

- 位置：`src-tauri/src/lib.rs:201` `.plugin(tauri_plugin_shell::init())`；`capabilities/default.json` 的 `shell:default`。
- 事实：前端从未 import `@tauri-apps/plugin-shell`；Rust 侧打开路径/URL 用的是 `open` crate（`lib.rs:337/344/361/648`），不是 shell 插件。
- `shell:default` 的实际授权范围（查 `gen/schemas/acl-manifests.json`）：仅 `shell:allow-open`，默认 scope 限 `http(s)://`、`tel:`、`mailto:`。
- 影响：给 webview 留了一条"打开任意外链"的 IPC 通道，而应用已有经过校验的 `open_path` 命令（`validate_open_url` 限 http/https，有测试覆盖）。若 webview 出现 XSS，这条通道可被用来弹外链/钓鱼页。属可移除的攻击面。
- 建议：移除插件注册 + 权限 + `Cargo.toml` 依赖（三处同步），确认无回归。

### S1-3 · P1 · `AGENTS.md` §13 版本信息与实际不符（1.4.0 vs 0.3.0）

- `AGENTS.md:689-690` 写"前端版本 1.4.0 / Tauri 应用版本 1.4.0"。
- 实际：`package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json` 均为 **0.3.0**，最新 tag 为 `v0.3.0`。
- 影响：这是 agent 最常读的文件之一，版本号错误会直接误导发版判断（`release.yml` 要求手输版本号）与"当前版本是否已含某修复"的推理。**本轮优先级最高的文档问题。**

### S1-4 · P2 · 技术栈 / 规模声明过期

| 位置             | 文档声明                  | 实际                                                                                   |
| ---------------- | ------------------------- | -------------------------------------------------------------------------------------- |
| `AGENTS.md:75`   | Vitest **4.1**            | `package.json` 为 `^5.0.5`                                                             |
| `AGENTS.md:551`  | 测试文件"40+ 个"          | **81** 个                                                                              |
| `AGENTS.md:566`  | E2E "共 17 个 spec"       | **18** 个（缺 `pdf-markdown-dialog.spec.ts`）                                          |
| `AGENTS.md:168`  | platformPresets"**8** 个" | 实际 **9** 个（§6.3 自己写的是 9 个，**文档自相矛盾**）                                |
| `TESTING.md:17`  | E2E "17 个 spec"          | **18** 个；且其结构树只列出 14 个（缺 `memory` / `pdf-markdown-dialog` / `whats-new`） |
| `TESTING.md:104` | fixtures"五个测试 PDF"    | 实际 6 个 PDF（另有 md / docx / svg）                                                  |

### S1-5 · P2 · `AGENTS.md` §4 项目结构遗漏实际源文件

程序化比对（按文件名）结果——§4 未列出但真实存在、且属于源码而非样式文件的：

- `src/services/markdownSanitize.ts`（194 行，**安全相关**）
- `src/utils/citationLinks.ts`（191 行）
- `src/components/documentViewerTypes.ts`
- `src/test/fixtures/memoryRetrievalCases.ts`（938 行，记忆检索 40 正 / 40 负评估集）
- `e2e/tauri-mock.ts`（E2E 的 Tauri mock，12KB）
- `scripts/gen-app-icon.mjs`、`scripts/sync-gitee-release.mjs`
- `src-tauri/build.rs`、`src-tauri/capabilities/default.json`
- `docs/` 只列了 3 个，实际 12 个 + `docs/reviews/`（含上一轮评审归档与本次 S0 报告）

说明：各组件的 `{Component}.css` 未列属有意为之（§4 已声明"每个组件配同名 CSS"）。

### S1-6 · P2 · CI 未接入格式门禁（与 S0 的 B0-3 直接相关）

- `ci-quick.yml` 只有 type-check / lint / 单元测试；`ci-full.yml` 的 frontend job 为 type-check / lint / build / test / npm audit。
- **五个 workflow 中没有任何 `format:check`**。
- 影响：S0 发现的 3 个未格式化文件（`docs/MEMORY_IMPLEMENTATION_REVIEW.md`、`src-tauri/tauri.conf.json`、`src/components/PdfViewer.keyboard.test.tsx`）不会被 CI 拦住，格式漂移会持续累积。

### S1-7 · P3 · `AGENTS.md` §11 CI 表遗漏一个 workflow

- 表中列 4 个（ci-quick / ci-full / release / landing），实际 **5 个**，缺 `gitee-sync.yml`。
- 该 workflow 在 §5.3 的备注里有描述，但 §11 的总表未收录，读者按表索骥会漏掉。

### S1-8 · P3 · 单实例插件仅 Windows / Linux

- `Cargo.toml` 用 `[target.'cfg(any(target_os = "windows", target_os = "linux"))'.dependencies]` 引入；`lib.rs:189` 用同条件 `#[cfg]` 注册。
- macOS 走 Finder 的 file-open 回调（`lib.rs:304`）。
- `AGENTS.md` §2 技术栈把 `single-instance` 与其他插件并列，未注明平台限制。设计本身合理（macOS 系统行为已覆盖），属文档表达问题。

### S1-9 · P3 · 主题能力未在 §1「已实现能力」中体现

- 代码已完整实现：`settings.ts:25/55/125` 定义 `ThemeMode = system|light|dark`；`App.tsx:260-276` 应用到 `<html data-theme>` 并监听系统切换；`App.css:235` 有 dark token 组；`SettingsModal.tsx:1118-1131` 有选择器。
- §6.1 在 settings 字段里提到了"界面主题"，但 §1 的能力清单没有对应条目。

### S1-10 · 观察 · `open-pdf` 事件名为遗留命名（已妥善处理）

- `lib.rs:152` 注释明确："事件名保留 open-pdf 以兼容现有客户端，载荷支持全部已注册文档格式"。
- 配套的 `take_pending_open_pdfs` / `pending_open_paths` 同样是 PDF 命名但承载全格式。
- 结论：**不是缺陷**，是有意保留的兼容命名，记录以免后续 review 误判。

## 3. 已核实成立、无漂移的文档声明

| 文档声明                                            | 核实结果                                                                                                                                                                        |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §5.3 仅发布 Windows 安装包与可执行文件              | ✅ `release.yml` 仅 `windows-latest`（`runs-on` 3 处：ubuntu×2 门禁 + windows 构建）                                                                                            |
| §11 ci-full 四个 job 并行、双浏览器 E2E             | ✅ frontend / rust / rust-windows-check / e2e(chromium+webkit)                                                                                                                  |
| §6.2 日志保留 3 个文件、release 默认 Warn           | ✅ `lib.rs:244` `KeepSome(3)`；`:225-230` debug=Info / release=Warn                                                                                                             |
| §9 CSP 不含 `https:`、webview 无外联                | ✅ 见 §1.3                                                                                                                                                                      |
| §10.3 词典 sha256 校验常量为空串                    | ✅ 与 `docs/BACKLOG.md` 未修复项一致（文档已如实标注）                                                                                                                          |
| §6.1 全部 46 个命令的签名与语义                     | ✅ 抽查 `open_path`（限 http/https）、`read_user_image`（扩展名白名单 + 20MB）、`export_text_file`（.md/.txt/.svg + 拒 AppData）、`open_print_file`（IPC 原始字节）均与描述一致 |
| §2 技术栈 Tauri 2.x / React 18 / Vite 6 / pdfjs 4.8 | ✅ 与 `package.json`、`Cargo.toml` 一致                                                                                                                                         |

## 4. 本阶段未做的事

- 未审查任何命令的**实现正确性**（授权白名单是否可绕过、路径穿越、并发）——属 S2/S3/S4。
- 未逐条验证 §6.2–§6.5 的行为描述（状态流、Agent loop、记忆）——属 S5–S7。
- 未修改 `AGENTS.md` 或任何配置。

## 5. 建议的下一步

1. **S1-3（版本号）建议单独修**：它是唯一会持续误导后续所有 agent 推理的文档错误，改动面极小（一行）。
2. S1-1 + S1-2（权限与 shell 插件）可合并为一个"最小权限收敛"变更，需同步改 `Cargo.toml` / `lib.rs` / `capabilities` 三处并跑一遍 `cargo test` + E2E。
3. S1-4 / S1-5 / S1-7 / S1-9 属文档刷新，建议一次性做，但优先级低于 S2–S4 的代码审查。
4. S1-6（CI 格式门禁）与 S0 的 B0-3 是同一问题的两面，建议一起决策：要么接入 CI 并格式化，要么明确放弃格式门禁。
