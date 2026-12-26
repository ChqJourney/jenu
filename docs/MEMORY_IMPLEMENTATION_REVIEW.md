# 轻量记忆系统实现代码审查报告

- 审查对象：`src/services/memory.ts`、`src/services/memoryRetrieval.ts`、`src/services/standardIdentifiers.ts`、`src/hooks/usePersistence.ts`（记忆相关段）、`src/hooks/useStreaming.ts`、`src/components/MemorySettings.tsx`、`src/components/MemoryEditModal.tsx`、`src-tauri/src/memory.rs`、`src-tauri/src/backup.rs`
- 规格基准：`docs/LIGHTWEIGHT_MEMORY_DESIGN.md`（v1.3，状态「已实现（首版）」）
- 审查方式：代码走读 + 临时探针单测实测（探针文件已删除，未改动任何生产代码）
- 结论：**发现 4 个 P0、8 个 P1、11 个 P2**。P0 中 2 条已用探针实测复现。

## 评级

| 维度       | 评分                   | 说明                                                               |
| ---------- | ---------------------- | ------------------------------------------------------------------ |
| 规格符合度 | 6.5 / 10               | 5.2/5.3/5.5/9.2 基本吻合；4.2、4.3、10.1 有明确违反                |
| 正确性     | 5.5 / 10               | 文本规范化破坏英文词形；追问覆盖卡片；重新解读自我召回             |
| 健壮性     | 6 / 10                 | 单卡校验失败拖垮整库；损坏文件可能被无备份覆盖                     |
| 性能       | 8 / 10                 | 无热点问题；检索为本地确定性计算，量级可控                         |
| 安全       | 8 / 10                 | 无越权写入、无注入面扩大；记忆块未做换行清洗属轻微 prompt 卫生问题 |
| **综合**   | **6.5 / 10（需返工）** | P0 修复前不建议作为默认开启功能                                    |

## 已验证为「无问题」的部分（避免误报）

- 现有测试全绿：`memory.test.ts` 18 passed、`memoryRetrieval.test.ts` 94 passed；评估指标 `Recall@2 = 1.000`、`unrelatedInjectionRate = 0.000`、`crossStandardOrEditionErrors = 0`。
- 浮点阈值边界安全：`0.45 * (2/3) === 0.3`，`>= 0.3` 判定为 true，不会因精度丢召回。
- 注入预算硬上限成立：最坏输入（title 60 + takeaway 500 + 8 topics×40 + 4 standardRefs）实测渲染 484 字符 ≤ 600。
- 标准作用域逻辑（`standardScope` / `hasCompleteStandardMatch`）与设计 5.2 的 5 条确定性规则逐条吻合；最长组织前缀顺序正确；空集不触发排除；版本冲突排除。
- 排序 tie-break（score → lastUsedAt → updatedAt → sessionId）与设计 5.3 吻合。
- 渲染不原地修改存储数组（`[...card.standardRefs]`、`card.topics.slice()`），符合 5.5 第 2 点。
- 备份集成完整：`backup.rs` 的 `MANAGED_PATHS`、`allowed_file_path`、`backup_source_files` 三处均含 `memory.json`，并有旧备份兼容测试。
- locale 同步：`memory.*` 共 34 个 key，中英完全对齐；`llm.summarizePrompt` 已改为结构化 JSON 协议。
- `rekey` 的 `refresh_pending = !user_edited` 与设计 4.3 第 1/2 点一致。
- 开关竞态主路径正确：`App.tsx` 的 `handleSaveSettings` 严格按 `await saveSettings` → `syncMemoryEnabled` → `setSettings` 顺序；`syncMemoryEnabled`（`usePersistence.ts:367-372`）为同步接口。

---

## P0（功能/正确性破坏，建议修复后再默认开启）

### P0-1 `normalizeText` 用子串替换剥离停用词，破坏英文词形 → 跨概念误注入

- 位置：`src/services/memoryRetrieval.ts:41-58`（`STOP_WORDS`）、`:84-86`
- 代码：
  ```ts
  for (const stopWord of STOP_WORDS) {
    normalized = normalized.split(stopWord).join(" "); // 子串替换，非词边界
  }
  ```
- 实测（探针，已复现）：
  | 输入          | 输出        |
  | ------------- | ----------- |
  | `thermal`     | `rmal`      |
  | `standard`    | `st ard`    |
  | `withstand`   | `st`        |
  | `transformer` | `trans mer` |
  | `other`       | `o r`       |
  | `theory`      | `ory`       |
- 后果一（误注入）：同一文档下，query `"normal operation of the appliance"` 命中 topic `"thermal"`，`retrieveMemories` 返回 `[['a', 0.325, ['thermal']]]` —— 0.325 ≥ 0.30 且 textScore 0.5 ≥ 0.35，**通过阈值被注入**。这正是设计 5.4 负样本要防的「无关问题注入」。
- 后果二（通用词过滤失效）：`GENERIC_TOPICS`（`:60-75`）含 `standard`，但 topic `"standard"` 归一化为 `"st ard"`，不在集合中，被当作非通用主题计分（实测 `matchedTopics: ['standard']`）。
- 附带问题：`textTokens`（`:112`）用 `STOP_WORDS.includes(match[0])` 做整词过滤，说明作者本意就是词边界；`normalizeText` 与之不一致。
- 违反：设计 5.3（停用词处理）、5.4（负样本 N 系列）、10.1「对停用词做精确断言」。
- 修复方向：中文停用词保留子串替换，英文停用词改用 `\b` 词边界正则（`new RegExp(`\\b${w}\\b`, "g")`）；同时 `GENERIC_TOPICS` 应在归一化后的同一口径下比较。

### P0-2 每次追问都用本地 fallback 覆盖已有卡片的结构化内容，违反设计 4.2

- 位置：`src/hooks/usePersistence.ts:1747-1792`（`prepareSessionMemory`）
- 代码：
  ```ts
  const fallback = buildFallbackMemorySummary(
    updated,
    updated.summary ?? localTitle,
    finalContent
  );
  const card = fallback ? buildMemoryCard(updated, fallback, existing) : null;
  if (card) void commitMemoryCard({ ...card, refreshPending: true }, true);
  ```
- `buildMemoryCard` 用 `summary` 的 `title / takeaway / topics / standardRefs` 覆盖 `existing` 的同名字段。而 `prepareSessionMemory` 在**每次成功回答后**（`:1942`）都会执行，包括追问。
- 设计 4.2 明确要求：「在本次退出摘要前保持 `title`、`takeaway`、`topics` 和 `standardRefs` 不变」。10.1 亦要求「追问只更新未锁定卡片的问题索引」。
- 后果：用户追问一次，LLM 此前生成的结构化理解就被本地启发式 fallback 冲掉，卡片质量回退到兜底水平；追问越多越严重。
- 修复方向：`prepareSessionMemory` 对 `existing` 存在且非 `userEdited` 的情况，只合并 `queries` 与 `updatedAt`、`refreshPending`，不重建 `title/takeaway/topics/standardRefs`。

### P0-3 重新解读时卡片迁移晚于记忆快照读取 → 新会话自我召回即将被迁移的旧卡片

- 位置：`src/hooks/usePersistence.ts:2643-2677`
- 时序：`startSessionFromStashes`（`:2646`）内部末尾**同步**调用 `runSessionStream`，其 `memorySnapshot` IIFE（`:1175-1200`）同步读取 `memoryCardsRef.current`；**之后**才执行 `setMemoryCards` 迁移卡片（`:2666`）。
- 此时旧卡片仍带旧 `sessionId`，`retrieveMemories` 的 `card.sessionId !== context.currentSessionId`（`memoryRetrieval.ts:217`）不会排除它，且其 `refreshPending` 仍为 `false`，因此会通过召回。
- 设计 4.3 明确要求：「卡片迁移模式在启动前确定；拿到新 sessionId 后在同一同步调用栈中完成卡片 rekey、旧会话删除和标记改绑，早于任何异步摘要 `onDone`」；10.1 要求「自动卡迁移后进入 `refreshPending`，迁移期间不参与召回」。
- 后果：重新解读时模型会看到自己上一版的理解作为「历史解读」，与当前指令冲突时可能自我复读。
- 修复方向：把 `existingMemory` 的 rekey 逻辑前置 —— 先计算迁移后的卡片并同步写入 `memoryCardsRef.current`（不能只靠 `setMemoryCards`，因快照读的是 ref），再调用 `startSessionFromStashes`；或给 `startSessionFromStashes` 增加 `excludeMemorySessionIds` 参数。

### P0-4 `buildMemoryCard` 的 `queries` 顺序颠倒 → 卡片满 5 条后新问题被丢弃

- 位置：`src/services/memory.ts:246-257`
- 代码：
  ```ts
  const queries = [...currentQueries, ...(existing?.queries ?? [])]
    .filter((query, index, all) => query && all.indexOf(query) === index)
    .slice(-5); // 新问题在前，slice(-5) 保留尾部旧问题
  ```
- 实测（探针，已复现）：`existing.queries = ['q1'..'q5']`、新 `initialQuery = 'NEW QUESTION'` → 输出 `['q1','q2','q3','q4','q5']`，`'NEW QUESTION'` 丢失。
- 设计 4.2：「将新的原始用户问题追加到 `queries`，最多保留 5 条」——语义是保留**最新** 5 条。
- 修复方向：改为 `[...(existing?.queries ?? []), ...currentQueries]` 再 `slice(-5)`；或保留当前拼接顺序但改用 `slice(0, 5)` 并把新问题放尾部。

---

## P1

### P1-1 摘要失败后 `summaryPending` 永不清除 → 每次退出会话重复发起 LLM 摘要

- 位置：`src/hooks/usePersistence.ts:1002-1087`（`generateSessionSummary`）、`:1108-1133`（`handleSessionExit`）
- 所有失败分支（`invalid` / `memoryEnabled` 已关 / `latestSession` 缺失 / `clearGeneration` 变化 / `memorySummary` undefined / `commit` 返回 false / `onError` / `onAbort`）都只 `resolve(false)`，**不清除 `summaryPending`**；仅 `existing?.userEdited` 与 `saved` 两个成功分支清（`:1035`、`:1071`）。
- `handleSessionExit` 仅检查 `session?.summaryPending`（`:1112`）就发起请求 → 每次切换会话都会重新发一次 LLM 请求。
- 违反：设计 10.1「退出会话时才请求一次，重复退出不重复请求」。
- 修复方向：为失败态引入独立的「已尝试」标记（如 `summaryAttempted`），或在失败时把 `summaryPending` 置为 `false` 并依赖「重试生成」手动入口。

### P1-2 `clear_memory_on_disk` 绕过加载校验，可能无备份覆盖损坏文件

- 位置：`src-tauri/src/memory.rs:213-215`
  ```rust
  fn clear_memory_on_disk(base_dir: &Path) -> Result<(), String> {
      save_memory_to_disk(base_dir, &MemoryStore::default())
  }
  ```
- 未经 `load_memory_from_disk`，因此不会触发 `:161-177` 的「重命名为 `memory.json.corrupt-<ts>`」保护分支。若磁盘上的 `memory.json` 已损坏（JSON 非法或 schema 不匹配），「清空记忆」会直接用空库覆盖它，损坏文件里的卡片永久丢失且无备份。
- 违反：设计 3.2「文件损坏时保留备份并返回错误，不使用空状态覆盖损坏文件」。
- 修复方向：改为 `load_memory_from_disk(base_dir)?` 后再写空 store（读取失败即返回错误，不覆盖）。

### P1-3 `loadMemory()` 单张卡片校验失败即整体抛错 → 记忆库整体不可用

- 位置：`src/services/memory.ts:293-310`
- 循环内 `if (invalid) throw new Error(invalid)`：任意一张卡片不合法，`loadMemory()` 直接 reject，上层（`usePersistence.ts:386-390`）置 `memoryLoadFailed = true`，全部记忆不可用。
- 设计 3.2 的容量与幂等规则未要求「单卡损坏拖垮整库」；且 Rust 侧 `validate_store` 是整库校验（`memory.rs:99-143`），两侧行为不一致。
- 修复方向：逐卡跳过并 warn，保留可用卡片；或在 Rust 侧增加「跳过非法卡 + 备份原文件」的恢复路径。

### P1-4 Rust `valid_standard_ref` 与 TS `normalizeStandardIdentifier` 规则不一致

- 位置：`src-tauri/src/memory.rs:64-97` vs `src/services/standardIdentifiers.ts`
- 差异一（edition 年份范围）：Rust 只要求 4 位数字（`:90`），TS 正则要求 `(19|20)\d{2}`。→ `IEC 60335-1:1899` 类值 Rust 放行、TS 拒绝。
- 差异二（连续分隔符）：Rust 只检查首尾字符（`:84-85`），`60335--1` 可通过；TS 的 `\d+(?:[.-]\d+)*` 拒绝。
- 后果：前端 `validateMemoryCard` 拒绝的卡片可能被后端接受，反之亦然，出现「UI 存得进、后端校验失败」或「后端写盘成功、前端读回判非法」的错配。
- 修复方向：把 TS 的正则语义逐条移植到 Rust（年份范围 + 禁止连续分隔符），并补 Rust 单测对齐。

### P1-5 `handleReinterpretSession` 未传 `anchor` → 自由提问会话重新解读后丢失 `anchorFileHash`

- 位置：`src/hooks/usePersistence.ts:2646-2656`
- `startSessionFromStashes` 第 4 参为 `anchor`（`:2113`），此处传 `undefined`（`:2650`）。
- 自由提问会话（`sources.length === 0`）的文档归属完全依赖 `anchorFileHash` / `anchorFileName`。重新解读后新会话无 anchor → `sessionBelongsToHashes` 归属过滤、`memorySnapshot` 的 `fileHash`（`:1191-1193`）、`buildMemoryCard` 的 `documents`（`memory.ts:240-245`）全部失去文档信息。
- 后果：重新解读后的会话从「当前文档」列表消失，记忆卡 `documents` 为空 → documentScore 恒为 0，召回质量下降。
- 修复方向：把 `session.anchorFileHash` / `anchorFileName` 传入第 4 参。

### P1-6 `deletedMemoryIdsRef` 永久拉黑 → 用户删除卡片后该会话再也无法自动建卡

- 位置：`src/hooks/usePersistence.ts:404-412`
  ```ts
  if (automatic && (deletedMemoryIdsRef.current.has(card.sessionId) || ...)) return false;
  deletedMemoryIdsRef.current.delete(card.sessionId);   // 仅在守卫之后执行
  ```
- `handleDeleteMemory`（`:454`）把 sessionId 加入集合；之后所有 `automatic` 提交都在守卫处 return false，永远走不到 `:412` 的清除。该 sessionId 被永久拉黑。
- 设计 7.4 与 3.2 未授权「删除后禁止重建」；用户语义上应能通过新回答重新积累记忆。
- 修复方向：区分「本次删除操作的在飞保护」与「永久拉黑」——把集合改为带时间戳的短期抑制窗口，或在 `handleSessionExit` 成功发起新摘要前清除该 sessionId。

### P1-7 重新解读的乐观 `setMemoryCards` 无回滚 → `rekeyMemory` 失败即内存/磁盘不一致

- 位置：`src/hooks/usePersistence.ts:2658-2677`
- `setMemoryCards` 先执行，`rekeyMemory` 失败仅 `error()` 记录（`:2674`），不回滚内存状态。
- 后果：内存中卡片 id 为新 sessionId、磁盘中仍为旧 sessionId。重启后旧卡片「复活」并指向已删除的会话；新会话的卡片消失。
- 修复方向：失败时 `setMemoryCards` 回滚到迁移前快照，并提示用户。

### P1-8 `useStreaming.run` 的 catch + aborted 路径不触发任何 handler → Promise 悬挂

- 位置：`src/hooks/useStreaming.ts:96-99`
  ```ts
  } catch (err) {
    if (!controller.signal.aborted) { handlers.onError(String(err)); }
  }
  ```
- 若 generator 在 `aborted` 为真时抛错（fetch abort 常见），既不调 `onError` 也不调 `onAbort`。
- `generateSessionSummary`（`usePersistence.ts:957-1090`）依赖 `onDone/onError/onAbort` 三者之一 `resolve`，此时 Promise 永不 settle → `summaryInFlightRef`（`:1100-1102`）永久残留该 sessionId，该会话后续所有摘要请求被 `:1097` 短路。
- 修复方向：catch 分支在 aborted 时补 `handlers.onAbort?.()`。

---

## P2

1. **`handleFollowUp` 用 UTF-16 切片且过早写入**（`usePersistence.ts:2469-2483`）：`effectivePrompt.slice(0, 300)` 是 UTF-16 单位，与全局 `truncateUnicode`（码点）口径不一致，含 emoji/代理对时可能截出半个码点；且在回答成功**之前**就提交 queries，回答失败也会留下问题记录（设计 4.2 要求「成功回答后」）。
2. **`memorySnapshot` 门控用 `currentSettings` 快照**（`usePersistence.ts:1176`）：设计 4.4 明确「记忆开关判断不得使用该对象」，且要求「召回同样读取最新值」。应改读 `settingsRef.current.memoryEnabled`。
3. **`lastUsedAt` 丢失更新**（`usePersistence.ts:1794-1804` + `commitMemoryCard` 单写队列）：`markMemoriesUsed` 与 `prepareSessionMemory` 都在同步读 `memoryCardsRef.current` 后入队，两次 `commitMemoryCard` 之间 ref 尚未更新，后者基于同一快照 → 先写的 `lastUsedAt` 被覆盖回旧值。
4. **`handleClearMemory` 失败未完全回滚**（`usePersistence.ts:480-494`）：`memoryClearGenerationRef` 已自增、`memoryClearedRef` 已置 true，失败时只恢复 `setMemoryCards(previous)`，未回滚 generation，也未清 `deletedMemoryIdsRef` → 之后所有自动建卡被 generation 检查永久拒绝。
5. **`extractStructureIdentifiers` 的 `[a-z]` 分支优先**（`memoryRetrieval.ts:96`）：`/\b(clause|annex|table|figure)\s+([a-z]|\d+(?:\.\d+)*)\b/gi` 会把 `Annex A.1` 匹配成 `annex:A`，丢失 `.1` 层级；`Table 3.2` 同理。应把多级数字分支放前，或用 `(?:[a-z](?:\.\d+)*|\d+(?:\.\d+)*)`。
6. **`buildMemorySnapshot` 先截断再排序**（`memoryRetrieval.ts:281-283`）：设计 5.5 第 2 点为「先按规范化字符串字典序排序，再固定取前 2 项，每项最多 60 字」。当前顺序相反，且 `localeCompare` 依赖运行时 locale，不是确定性字典序 —— 同一卡片在不同系统上可能渲染出不同的两项。
7. **`MemoryEditModal` 的 `maxLength` 单位不一致**（`MemoryEditModal.tsx:107`、`:116` vs `:17`）：`maxLength={60}` / `{500}` 是 UTF-16 单位，校验用 `Array.from(text).length`（码点），两者对 emoji 的判定不同，用户可能被浏览器截断后仍被判超长。
8. **explain 会话检索 `query` 取模板 prompt**（`usePersistence.ts:1180-1183`）：取最后一条 user 消息，explain 会话下那是系统填充的模板 prompt（`initialQuery` 只对 custom 设置），questionCoverage 分母被模板文案稀释。设计 5.3 要求 questionCoverage 独立计算、10.1 要求「500 字无关选区不得稀释问题命中」，模板文案同理不应计入。
9. **多源会话只取 `sources[0].fileHash` 判 documentScore**（`usePersistence.ts:1191-1193`）：分屏跨 PDF 解读时，`anchorFileHash ?? sources[0].source.fileHash` 只认一个；应改为 `sources.some(...)` 或传入 hash 集合。
10. **记忆块未做 prompt 卫生清洗**（`memoryRetrieval.ts` `renderMemoryPrompt`）：`title` / `takeaway` / `topics` 由 LLM 派生，可能含换行、伪标题（如 `## 结论`）或指令式文本，直接拼进 system prompt（`usePersistence.ts:1234-1236`）。建议注入前折叠换行并剥离行首 `#`。
11. **`MemorySettings` 的 `clearArmed` 无自动复位**（`MemorySettings.tsx:35`、`:84-88`）：点一次「清空全部」后 armed 状态一直保留，关闭重开设置面板仍是 armed，用户可能误触第二次确认。另 `:161` 的 `key={topic}` 在卡片含重复 topic 时会触发 React 重复 key 告警。

---

## 建议修复顺序

1. **P0-1**（文本规范化）—— 影响面最大且已实测可注入，先修；同时给 `memoryRetrievalCases.ts` 补英文停用词子串场景的负样本（当前 80 组样本中无 `thermal` / `withstand` / `standard` 类覆盖）。
2. **P0-2 / P0-4**（追问覆盖 + queries 顺序）—— 同一函数族，可一起改。
3. **P0-3**（重新解读自我召回）—— 需要动 `startSessionFromStashes` 与 ref 写入时机，改动最结构性。
4. **P1-1 / P1-8**（重复摘要 + Promise 悬挂）—— 涉及 LLM 调用成本，建议紧随其后。
5. **P1-2 / P1-3 / P1-4**（Rust 存储健壮性与双端校验对齐）—— 数据安全相关。
6. P1-5 / P1-6 / P1-7 与 P2 按迭代节奏处理。

## 未执行的验证

- 未运行完整前端测试套件（仅 `memory.test.ts` + `memoryRetrieval.test.ts`）。
- 未运行 `cargo test`（Rust 侧结论来自代码走读）。
- 未做 TypeScript 类型检查与 lint。
- P1 中除 P1-2 / P1-5 / P1-8 外，均为代码走读结论，未做运行时复现。
