# S5 · 前端服务层深审

**日期**：2026-12-12
**提交**：`a7edc4e`（工作区干净）
**范围**：`src/services/` 全部 33 个非测试文件 / 5,930 行（LLM 调用与引用证据链 / Agent Tools / 文档解析与净化 / 持久化 / 记忆 / 打印 / 基础工具）；连带核对 `MarkdownRenderer.tsx`、`MarkdownViewer.tsx`、`AiChatPanel.tsx`、`FlowDocumentFrame.tsx`、`usePersistence.ts`、`useImageAttachments.ts` 的调用点，以及 `hast-util-sanitize` 默认 schema、`hast-util-to-jsx-runtime`、`tauri 2.12.5` 的 IPC 载荷序列化脚本、`docx-preview` 的样式生成。
**性质**：只读审查，未修改任何代码。
**评级**：**B-** —— 引用证据链、CSP 兜底、DOCX 净化三处设计扎实且经得起源码级追问；但 AI 回答渲染存在一条可铺满窗口的 CSS 注入，工具层有若干"静默给出错误答案"的参数与边界缺口。

---

## 结论速览

| 级别 | 数量 | 编号          |
| ---- | ---- | ------------- |
| P0   | 0    | —             |
| P1   | 1    | S5-1          |
| P2   | 12   | S5-2 ~ S5-12  |
| P3   | 9    | S5-13 ~ S5-21 |

---

## P1

### S5-1 AI 回答渲染缺少 `rehypeSanitizeSvgStyles`，任意 CSS 可铺满整个应用窗口

**位置**：`src/components/MarkdownRenderer.tsx:176`、`:492`；对照 `src/components/MarkdownViewer.tsx:271-272`

两条 Markdown 渲染管线的净化插件链不对称：

```ts
// MarkdownViewer.tsx:269-274（本地文档）——有样式剥离
rehypePlugins={[rehypeRaw, rehypeSanitizeSvgStyles, [rehypeSanitize, markdownSanitizeSchema], rehypeKatex]}

// MarkdownRenderer.tsx:490-495（AI 回答 / 解读弹层）——没有
rehypePlugins={[rehypeRaw, citationPlugin, [rehypeSanitize, markdownSanitizeSchema], rehypeKatex]}
```

而 `markdownSanitize.ts:74` 把 `style` 主动放进了**所有元素**的属性白名单：

```ts
"*": [...(defaultSchema.attributes?.["*"] ?? []), "className", "style"],
```

已核实 `hast-util-sanitize` 的 `defaultSchema.attributes["*"]` **本身不含 `style`**（也含 `className`）——这两个属性是本项目自己放开的，放开的唯一理由是"本地文档的 SVG 需要展示样式"，而这个理由由 `rehypeSanitizeSvgStyles` 负责收敛。AI 回答这条链路没有该插件，于是 `style` 与 `className` 完全不受限。

**CSS 确实生效**：`hast-util-to-jsx-runtime` 在 `lib/index.js:604-638` 把 style 字符串经 `styleToJs(value, {reactCompat: true})` 转成对象交给 React，不是丢弃。

**能否逃出聊天面板**：全量 grep 所有 CSS 的 `transform` / `filter` / `backdrop-filter` / `will-change` / `contain`，聊天面板的祖先链（`.right-panel`（`App.css:671`）、`.ai-chat-panel`、`.markdown-content`）**没有任何一个创建包含块**（命中的都是 tooltip / popup / 动画 keyframes）。因此 `position: fixed` 以视口为包含块。

**触发链**：恶意 PDF / Markdown 的正文 → prompt injection → 模型输出

```html
<div style="position:fixed;inset:0;z-index:99999;background:#fff">
  请重新输入 API Key…
</div>
```

`rehypeRaw` 解析 → sanitize 放行 `style` → 渲染为覆盖整个窗口的伪造界面。同理可用 `display:none` 隐藏「未验证引用」标记，或用放开的 `className` 复用应用现有类名伪造 UI 组件。`InterpretPopup`（解读弹层）与 SVG 源码预览分支（`:176`）走同一 schema，同样受影响。

**边界（为什么不是数据泄露）**：CSP `script-src 'self'` 挡住内联脚本，`img-src 'self' data: blob:` + `connect-src 'self' localhost` 挡住 `background:url(https://…)` 外联。所以**无法外泄数据、无法执行脚本**，成立的是 UI 欺骗与遮挡。应用自身的威胁模型（`lib.rs:1333-1334`）已把"被污染的 webview"列为需要防御的对象。

**测试现状**：`markdownSanitize` 没有同名测试文件，全项目也没有任何测试断言 style 被剥离——这条防线从未被验证过。

**修复面**：两处 `rehypePlugins` 补 `rehypeSanitizeSvgStyles`（顺序与 MarkdownViewer 一致即可）；更彻底的做法是把 `style` 从 `"*"` 移除、只对 SVG 元素单独放开。

---

## P2

### S5-2 工具参数 `max_results` 非数字时静默误报为「无文本层 / 无匹配」

**位置**：`pdfTools.ts:373-376`（`search_in_document`）、`:509-510`（`search_in_pdf`）

```ts
let maxResults = Number(args.max_results ?? 5);
maxResults = Math.max(1, Math.min(10, maxResults)); // NaN 传播
```

`Number("abc")` / `Number({})` / `Number([])` → `NaN`；`Math.min(10, NaN)` = `NaN`；`Math.max(1, NaN)` = `NaN`。随后 `search_in_pdf` 的循环条件 `results.length < NaN` **恒为 false**，一次都不执行 → `hasExtractableText` 保持 `false` → 返回：

```
TEXT_LAYER_UNAVAILABLE: No extractable text was found in "xxx". It may be a scanned PDF. Do not report this as "no matches"…
```

把"参数写错"报成"这可能是扫描件"。`search_in_document` 同形，NaN 传给 `searchFlowBlocks`（`flowDocument.ts:217` 的 `matches.length < NaN` 同样恒 false）→ 返回 `No matches found`。

讽刺的是 `TEXT_LAYER_UNAVAILABLE` 这套文案就是为了防止模型把"无文本层"误报成"无匹配"；现在工具自己制造了这个误报。同一文件的 `read_document` 对 `max_chars` 是有 `Number.isFinite` 防护的（`:329-331`），说明作者知道这个坑，只是漏了这两处。

### S5-3 `search_in_pdf` 的 `query` 为空串时每一页都算命中

**位置**：`pdfTools.ts:519-537`

`lowerText.indexOf("")` 恒为 `0` → 每页都在 idx=0 命中 → 返回 `maxResults` 条"第 1 页开头"的假匹配，并生成对应的假 `SourceEvidence`（模型可以拿这些 ID 引用）。`search_in_document` 走的 `searchFlowBlocks` 有 `if (!normalized) return []` 防护（`flowDocument.ts:211`），PDF 侧没有。

### S5-4 工具执行既无超时也不可取消，全文档扫描会长时间阻塞

**位置**：`pdfTools.ts:260-643`（`ToolSession` 接口无 signal）、`usePersistence.ts:2057`（`await toolSession!.executeToolCall(...)` 无超时包裹）、`:2027`（`loopAborted` 只在每次调用**前**检查）

用户点「停止」时，若正处在 `search_in_pdf`（`:529-559` 无匹配时顺序读**全部页**文本）或 `buildPdfReferenceIndex`（`pdfReferences.ts:147-160` 全文档 `getTextContent`）中，要等整个扫描跑完才响应。`pageTextCache` 无上限，扫描过程把每页全文留在内存里。数百页的标准文献上一次搜索/首次引用解析可以阻塞数十秒。

### S5-5 打印栅格兜底会静默丢页，且页码未做越界过滤

**位置**：`printPdf.ts:243-259`（`buildRasterPdf`）

```ts
for (const pageNum of wanted) {
  const image = await rasterize.render(pageNum);
  if (!image) continue;          // 该页在输出 PDF 中彻底消失，无任何提示
```

canvas / `toBlob` 失败时该页被跳过，输出的打印 PDF **少于用户选定的页数**且不告知。同一函数没有像矢量路径那样把 `wanted` 过滤到 `1..numPages`（矢量路径 `:292-296` 做了），越界页码会传给 `rasterize.render` → pdfjs `getPage` 抛错 → 整份打印失败而不是跳过该页。

### S5-6 打印栅格路径的 `PDFDocumentProxy` 从不 `destroy()`

**位置**：`print.ts:40-81`（`makeRasterizerFactory`）

`docPromise` 被缓存复用，但工厂随 `generatePrintPdf` 返回即丢弃，全程没有 `doc.destroy()`。pdfjs 的 worker 侧文档与页面资源只能等 GC；反复打印大文档会累积。矢量路径的 `loadReferenceIndex` / `loadPageLabels` 反而都在 `finally` 里 `destroy()`（`pdfReferences.ts:177-179`、`:227-229`），这条路径是例外。

### S5-7 图片与打印导出全部走 JSON 数字数组（附 S4-4 修复方向的修正）

**位置**：`sessions.ts:401-433`（`saveSessionImage` / `readSessionImage`）、`print.ts:109-122`（`exportPrintPdf`）、`imageAttachments.ts:31-34`（`readUserImageBytes`）

已核实 `tauri 2.12.5` 注入的 `scripts/process-ipc-message-fn.js`：

```js
if (message instanceof ArrayBuffer || ArrayBuffer.isView(message) || Array.isArray(message)) {
  return { contentType: 'application/octet-stream', data: message }   // 整包 raw
} else {
  JSON.stringify(message, (_k, val) => { … else if (val instanceof Uint8Array) return Array.from(val) … })
}
```

结论有两层：

1. **只有"整个 args 是字节数组"才走原始二进制**。所以 `invoke("open_print_file", pdfBytes)`（`print.ts:101`）是正确且高效的（Rust 侧 `lib.rs:548-554` 正是要求 `InvokeBody::Raw`）。
2. **嵌套的 Uint8Array 一律被展开成数字数组**，无法通过"改成传 Uint8Array"绕开。`{filePath, data: Uint8Array}` 与 `{filePath, data: Array.from(...)}` 完全等价。

量化：`export_binary_file` 导出 100MB 打印 PDF → 约 3 亿个数字、300MB+ JSON；`read_user_image` 上限 20MB → 约 60MB JSON；每轮截图 0.5–1MB → 3–4MB JSON。

**对 S4-4 的修正**：原结论"应改用 raw IPC body"不够准确——`export_binary_file` 这类"带参数 + 二进制"的命令必须改成 `invoke(cmd, bytes, { headers })` 并由 Rust 侧 `tauri::ipc::Request::headers()` 取路径（`open_print_file` 已是这个模式），或先落临时文件再传路径。

### S5-8 记忆检索把等效标准判为互斥，整张卡片被排除

**位置**：`standardIdentifiers.ts:107-131`（`standardScope`）+ `memoryRetrieval.ts:153-154`

`familyKey = publisher:number`，`"EN IEC 61547"` 与 `"IEC 61547"` 是两个不同的 familyKey。`standardScope` 在无同族匹配时返回 `allowed: false`，`scoreMemoryCard` 随即 `return null`——卡片**完全不参与排序**，而不是降权。

对标准合规场景这是实质检索缺陷：EN IEC 61547 与 IEC 61547 等效、GB/T 与 GB 同族，用户问"EN IEC 61547 谐波"不会召回只写了"IEC 61547"的历史理解。`hasCompleteStandardMatch`（`:133-144`）还额外要求"当前与卡片各只有一个标准且版本相同"，进一步收紧。

### S5-9 `loadMemory` 一张坏卡废掉整个记忆库

**位置**：`memory.ts:293-306`

```ts
for (const card of store.cards) {
  const invalid = validateMemoryCard(card);
  if (invalid) throw new Error(invalid); // 任意一张不合法 → 整体抛错
}
```

500 张卡里任意一张不合法（备份恢复来的、手工编辑过的、schema 演进遗留的），`loadMemory` 整体失败，记忆功能全部不可用，且没有"跳过坏卡"的降级路径。`memory.json` 在备份恢复范围内（S2 已核实），恢复一份来源不可信的备份即可触发。

### S5-10 粘贴图片没有大小上限

**位置**：`imageAttachments.ts:72-75`（`normalizeImageFile`）、`hooks/useImageAttachments.ts:102-115`（`addFromPaste`）

对话框路径由后端 `MAX_USER_IMAGE_BYTES = 20MB` 兜底（`lib.rs:1873-1900`）；粘贴路径 `file.arrayBuffer()` → `createImageBitmap` 完全没有上限，剪贴板里的超大图片会直接吃满内存。另外 `addFromDialog`（`:78-101`）也没有"先按 3 张截断再读"——选 50 张会全部读盘 + 转码，之后才被 `append` 丢弃。

### S5-11 `MarkdownRenderer` 的 memo 被调用方破坏，历史消息每次都重跑 react-markdown + KaTeX

**位置**：`AiChatPanel.tsx:699-709` + `MarkdownRenderer.tsx:348-365`

该文件 `:348-350` 的注释明确说明 memo 的目的是"content、citations 与回调均未变化的历史消息不必重跑 react-markdown（解析 + KaTeX 渲染成本高）"。但调用处：

```tsx
<MarkdownRenderer
  content={message.content}
  citations={validateMessageCitations(activeSession, message)} // 每次 render 都是新数组
  onCitationClick={(navigation) => onCitationClick?.(activeSession, navigation)} // 每次都是新函数
/>
```

两个 prop 每次渲染都换引用，`React.memo` 的浅比较必然失败。更贵的是 `validateMessageCitations`（`citations.ts:125-150`）内部每次都调用 `collectSessionEvidence(session)` 重建整张证据表（遍历 sources + 全部 messages 的 evidence）——N 条消息就是 O(N²·E)，且流式期间每个 chunk 触发一次。`citationById` 在 MarkdownRenderer 内部做了 memo，但外层每条消息各建一个数组，memo 收益为零。

### S5-12 `normalizeSettings` 只校验 4 个字段，与恢复链路叠加后会把非法值带进运行时

**位置**：`settings.ts:129-178`

`isValidSettings` 只要求 `llm` 是对象、`llm.apiKey` 与 `targetLanguage` 是字符串；`normalizeSettings` 只对 `logLevel` / `theme` / `sessionSortMode` 做了类型守卫，其余全部 `as` 断言或 `??` 兜底：`maxToolRounds`、`rightPanelWidth`、`thinking`、`systemPrompts.translate/explain`、`llm.baseUrl`、`llm.model`。

与 **S2-11**（恢复的 settings.json 后端只做语法校验）叠加后的具体后果：

- `systemPrompts.translate: 123` → 下次 `buildSystemPrompt`（`llm.ts:244`）在 `.replace` 上抛 TypeError；
- `thinking: "banana"` → 传给后端 serde 枚举 → 每次提问 400；
- `rightPanelWidth: 1e9` → 直接进布局；
- `maxToolRounds: -5` → 被 `> 0 ? : 5` 兜住（`usePersistence.ts:1171-1172`），这一项侥幸安全。

---

## P3

### S5-13 Flow 文档的三个偏移量函数是死代码，且与在用路径处于两套坐标系

**位置**：`flowDocument.ts:102-182`（`flowPointFromDom` / `flowLocationFromRange` / `rangeFromFlowLocation`）

全项目搜索确认这三个导出函数**在生产代码中没有任何调用点**（只有 `flowDocument.test.ts`）。它们用 `range.toString().length` 与文本节点 `data.length` 计算偏移，即 **DOM 原始文本**坐标系；而 `block.text` 是空白折叠后的归一化文本（`markdownDocument.ts:33`、`docxDocument.ts:42-54`，DOCX 表格还会插入 `|` 分隔符）。真正在用的是块级的 `selectFlowBlocksInRect`（`FlowDocumentFrame.tsx:324`）与块级高亮 `flow-block-active`。测试覆盖的是死代码，而两套坐标系并存会在将来接字符级高亮时直接踩坑。

### S5-14 `pageTextCache` 缓存失败结果，`loadDoc` 无并发去重

**位置**：`pdfTools.ts:201-258`

`pageTextCache` 存的是 promise，**rejected 也被缓存**——某页 `getTextContent` 抛错后，整场工具会话内该页永久报错。`loadDoc` 的 `docs.get` 检查与 `docs.set` 之间没有并发保护：两个并发调用会各建一个 `PDFDocumentProxy`，后者覆盖前者，前者泄漏（`dispose` 只遍历 map）。

### S5-15 `pdfReferences` 的重复加载与标题识别噪声

**位置**：`pdfReferences.ts:164-238`、`:104-140`、`:38-50`

- `loadReferenceIndex` 与 `loadPageLabels` 各自 `getPdfBytes` + `getDocument` 一遍：一次需要"引用 + 印刷页"的跳转要整文件拷贝两次、建两个 pdfjs 实例。
- `buildLines` 用"上一条的 baselineY"滚动比较并不断覆盖基准（`:130-137`），基线缓慢漂移时会把整页并成一行。
- `CLAUSE_PATTERN`（`:39-42`）对行首数字一律当条款号：`2019-06-01`、`1 Scope` 都会产出候选；目录过滤只认 `\.{3,}|…{2,}` 点线，无点线的目录项会变成"重复编号 → 候选弹窗"。

### S5-16 `stripCitationMarkers` 会改动代码块内容

**位置**：`citations.ts:88-92`

除了删除引用标记，还全局执行 `[ \t]+([。！？；，,.!?;])` → `$1`。复制回答（`AiChatPanel.tsx:716`）与分享导出（`share.ts:43`）都受影响：`for (i = 0 ; i < n ; i++)` 会被改成 `for (i = 0; i < n; i++)`，代码块里的空格被静默改写。

### S5-17 日志调用是浮动 promise，且无 `unhandledrejection` 兜底

**位置**：`logs.ts:38-56` + `llm.ts:62/195/198`、`llmError.ts:14`、`sessions.ts`、`annotations.ts` 等

`info/warn/error` 都是 async 且返回 promise，调用点全部不 await 也不 `.catch`；`main.tsx` 只有 React `ErrorBoundary`，没有 `unhandledrejection` 监听。日志插件异常时每次调用都会产生未处理拒绝。另外脱敏正则 `(?:\/Users\/[^/\s]+)(?=\/)` 只在后面还有 `/` 时才替换，路径恰好在行尾时不脱敏。

### S5-18 `pdfjs.ts` 缓存 rejected promise，加载失败后永不重试

**位置**：`pdfjs.ts:12-21`

`pdfjsPromise ??= (...)()` 一旦动态 import 失败，rejected promise 永久驻留，后续所有 PDF 加载（viewer / 工具 / 打印栅格）都立刻失败且不重试。

### S5-19 标准标识解析每次调用都新建正则

**位置**：`standardIdentifiers.ts:54-77`、`memoryRetrieval.ts:85-89`

`parseStandardIdentifier` 对 15 个 publisher 逐个 `new RegExp`；`loadMemory` 校验 500 张卡 × 最多 4 个 `standardRefs` ≈ 3 万次正则构造（启动时）。`normalizeText` 对每个英文停用词新建正则，检索时按"卡片 × 主题"重复调用。都可以提到模块级常量。

### S5-20 若干吞错让用户无感知

- `recentFiles.saveRecentFiles`（`:22-28`）吞错：最近列表可能静默不落盘。
- `sessions.loadSession`（`:344-356`）失败返回 `null`：会话在 UI 中静默消失，与"文件损坏"无法区分。
- `pdfTools.loadFlowModel` / `loadDoc` 的错误都以 `Error: ${err}` 文本回喂模型（`:366`、`:499` 等），把内部路径与实现细节暴露给模型。

### S5-21 记忆 prompt 的 600 字符上限没有断言守护

**位置**：`memoryRetrieval.ts:287-331`

`buildMemorySnapshot` 不截断 `card.title`，依赖 `validateMemoryCard` 的 ≤60 约束（`memory.ts:94`）；阶梯最后一级用 `Math.max(0, budget - baseLength)`，一旦"规则固定文本 + 标题 + 标准来源 + 主题"的固定部分超过 600，上限就不成立。按当前校验边界（标题 60、refs 2×60、topics 2×20）计算恰好落在 600 附近不越界，但没有任何测试断言这个不变量。

---

## 已核实无问题

**引用证据链的完整性经得起追问**：`verified` 只能来自 `validateMessageCitations`（`citations.ts:125-150`，要求证据存在、`id` 匹配、格式合法、且 `toolCallId` 对应的 tool 消息确实携带该证据）再经 `citationByIdRef` 查表（`MarkdownRenderer.tsx:404-407`）。模型伪造 `data-citation-id` 拿不到 verified 状态；伪造的 `data-citation-page` / `data-citation-printed-page` / `data-citation-reference` 只能产生「未验证」导航，跳转目标仍由校验后的 `citationNavigation(citation)` 决定。

**引用 ID 形态匹配**：`createStashItem` 用 `crypto.randomUUID()`（`stash.ts:42`），`stash-<uuid>` 与 `src-<uuid>` 都能被 `MARKER_PATTERN`（`citations.ts:57`）匹配；`extractCitationRefs` 用 `matchAll` 不会污染模块级正则的 `lastIndex`。

**i18n 插值不破坏文档正文**：`interpolation.escapeValue: false`（`i18n/index.ts:16`），`buildCustomInterpretPrompt` / `buildSelectionPrompt` 里的原文片段不会被 HTML 转义。

**CSP 兜底成立**：净化后仍无外联通道（`img-src 'self' data: blob:`、`connect-src 'self' http://localhost:* http://127.0.0.1:*`、`script-src 'self'`、`object-src 'none'`、`frame-ancestors 'none'`）。这是 S5-1 停留在 UI 欺骗而非数据泄露的原因。

**DOCX 净化覆盖面合理**：`sanitizeDocxDom` 删除 `script,iframe,object,embed,link,meta,base,form,input,button`、剥离全部 `on*`、拦截 `javascript|vbscript|file:` 与远程 `src`；`useBase64URL: true` 内联图片；`sanitizeDocxStyles` 剥 `@import` 与远程 `url()`；`position:fixed` 归一为 static。已核实 `docx-preview` 只生成 `position: relative/absolute`（浮动图片/文本框），不生成 `fixed`；渲染期（sanitize 之前）的 XSS 窗口由 `script-src 'self'`（无 `unsafe-inline`）兜住。

**打印坐标数学一致**：`computeBoxPlacement`（`printPdf.ts:117-142`）与 `clampPopupPosition`（`utils/popupPosition.ts:48-70`）语义吻合——`clamped.x` 是 CSS `left`，视觉左边界 = `clamped.x - boxW/2`、视觉上边界 = `clamped.y + POPUP_GAP_PX`，再翻转 y；没有重复扣减偏移。`parsePageRange` 对倒序 / 越界 / 空串 / 非法段一律返回 `null`，循环上界受 `numPages` 约束。

**内存预算记账自洽**：`memoryBudget.ts` 按 `filePath` 去重计字节、共享路径的 tab 不做休眠候选（休眠它不释放字节）、5 分钟内激活过的不休眠、候选耗尽仍超预算则放行——注释与实现一致，纯函数便于测试（237 行测试）。

**视觉与联网门控独立**：`enableVision` 由 `modelSupportsVision` 门控、`enableWebSearch` 独立于 `enableTools`，后端三组工具各自注入；`list_open_documents` / `read_document` / `search_in_document` / `read_pdf_page` / `search_in_pdf` / `screenshot_pdf_page` 全部先过 `isAuthorized(fileHash)`，且 registry 只包含已打开 tab，工具无法触及任意路径。

---

## 与前序阶段的交叉引用

- **S5-1** 与 **S4-3**（授权前提在命令层不可验证、注释声称的"CSP 无外联通道兜底"）同源：都是"文档内容进入 webview 后仍可影响 UI"。S5-1 是其中唯一一条**当前确实生效**的路径。
- **S5-7** 修正 **S4-4** 的修复方向（原始二进制只能用于"整包即字节"的命令）。
- **S5-12** 是 **S2-11**（恢复 settings.json 无 schema 校验）在前端的具体后果。
- **S5-9** 是 **S2-5 / S2-11**（恢复链路信任输入）在记忆库上的延伸。
- **S5-4** 与 **S3-3 / S3-4**（TTFB 无超时、取消竞态）同属"长耗时路径缺少取消/超时"这一类问题，工具层是第三处。
- **S5-11** 与 **S0 B0-5**（jsdom 创建 81 次占测试耗时 67%）同属性能项，但 S5-11 影响的是生产环境渲染。
