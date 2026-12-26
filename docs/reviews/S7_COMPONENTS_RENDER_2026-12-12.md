# S7 · 组件与渲染深审

**日期**：2026-12-12
**提交**：`a7edc4e`（工作区干净）
**范围**：`src/components/` 全部 39 个非测试文件 / 12,269 行 + `src/App.tsx` 2,026 行 + 全部 CSS 6,931 行。分六批读：`App.tsx` → `PdfViewer`(1522) → `PdfPage`(826) → `AiChatPanel`(1485) → `SettingsModal`(1467) → `FlowDocumentFrame`(571) / `MarkdownRenderer`(504) / `FlowAnnotationLayer`(193) / `MarkdownViewer`(284) / `DocxViewer`(105) / `InterpretPopup`(154) → 剩余 28 个中小组件；连带核对 `useTabs` / `useViewportManager` / `useSearchDomain` 的返回对象、`services/citations.ts` 的 `validateMessageCitations`、`App.css` 主题 token 覆盖。
**性质**：只读审查，未修改任何代码。
**评级**：**B** —— 渲染正确性无重大缺陷，`PdfPage` 的 canvas 生命周期（位图上限、离开渲染窗口释放、`page.cleanup()`）、`setPageWrapperRef` 的 per-page 回调缓存、`initialState` 不进任何 effect 依赖、主题 token 层（light 123 / dark 121，`App.css` 变量定义外零 `#hex`）都做对了。问题集中在**引用身份纪律**（比 S6-2 更深的一条独立击穿链）、**Flow 文档与 PDF 两条批注链路行为不一致**，以及**一处永不恢复的降级**。

---

## 结论速览

| 级别 | 数量 | 编号         |
| ---- | ---- | ------------ |
| P0   | 0    | —            |
| P1   | 1    | S7-1         |
| P2   | 4    | S7-2 ~ S7-5  |
| P3   | 6    | S7-6 ~ S7-11 |

---

## P1

### S7-1 滚动换页会重建 `tabs` 根对象 → 击穿 App 层 4 个回调 → 击穿**全部** `memo(PdfPage)`

这是与 **S6-2**（`sessions` 全量数组传给每个 `PdfPage`）**并列且更基础**的第二条独立击穿链：S6-2 只在 AI 流式期间成立，这条在**纯阅读、无任何流式**时每次翻页都成立。

链路逐环核实：

1. `useScrollPageSync.ts:16-19` 明确写"**`pageNum` is updated IMMEDIATELY on scroll (not debounced)**"；
2. `PdfViewer.tsx:485-498` 的 effect 依赖 `[pageNum, scale, onStateChange, tabId]`，页码一变就 `onStateChange({ pageNum, scale })`；
3. `App.tsx:1660` 把它接到 `tabs.handleViewerStateChange` → `useTabs.ts:548-578` 的实现是 `updateTabs(prev => prev.map(tab => tab.id === targetId ? { ...tab, ... } : tab))`——**无条件创建新数组与新 tab 对象，没有任何值相等守卫**（对比 `App.tsx:112-126` 的 `handleLayoutChange` 有 `prev.rightPanelWidth === layout.width` 守卫）；
4. `useTabs.ts:750-790` 的返回对象用 `useMemo` 包裹（注释写明"否则 App 每次渲染都拿到新对象，依赖它的 useCallback 会跟着重建，一路击穿 PdfPage 的 React.memo"），但依赖数组第一项就是 `tabs` → 数组一换，整个根对象换身份；
5. App 层四个回调把 `tabs` 根对象放进依赖：`handleSelection`（`:1051` `[tabs, splitView.isSplitView, splitView.secondaryTabId]`）、`handleExplainClick`（`:1449` `[layout, tabs, ...]`）、`handleSelectionAction`（`:1166-1172`）、`handleCopy`（`:1195` `[focusedTab, tabs]`）→ 全部重建；
6. `PdfViewer.tsx:228-251` 的 `handleSelection`（deps `[tabId, onSelection]`）与 `handleExplainClick`（deps `[tabId, onExplainClick]`）随之重建；
7. 两者作为 props 传给每个 `<PdfPage>`（`:1325` / `:1335`）→ `memo(PdfPage)`（`PdfPage.tsx:826`）的比较必然失败。

量化：500 页文档一次滚动翻过 30 页 ≈ **15,000 次 `PdfPage` render**。`shouldRender` 只门控 canvas 绘制（`PdfPage.tsx:227`），不阻止 React 执行 render 函数。

同一根因的附带产物：`activeTabInitialState`（`App.tsx:1472-1485`，deps `[tabs.activeTab]`）、`openFilePaths` / `openTabFileHashes`（`:1460-1470`，deps `[tabs.tabs]`）每次换页都产出新对象。

**已确认做对的部分**（说明这不是"全盘皆输"）：`pageViewports.get(p) ?? null`、`searchHighlightsByPage.get(p)`（`useSearchDomain.ts:293` useMemo）、`setPageWrapperRef(p)`（`useViewportManager.ts:386-396` per-page 回调缓存，注释说明是为了不 detach/reattach 破坏 IntersectionObserver）三者都是稳定引用；`initialState` **不进** `PdfViewer` 任何 effect 依赖数组（只在 `:253-274` 作 `useState` 初值），所以 `activeTabInitialState` 换身份不会误触发恢复逻辑。问题只在"从 `tabs` 根对象取回调"这一层。

---

## P2

### S7-2 `MarkdownErrorBoundary` 一旦触发永不恢复：流式期间一次解析异常，该消息永久降级为纯文本

`MarkdownRenderer.tsx:321-346`。类只有 `constructor` / `getDerivedStateFromError` / `render` 三个成员——**没有 `componentDidUpdate`、没有 `key` 驱动的重置、没有 `resetErrorBoundary`**。`hasError: true` 一旦置上就不再变化。

而 `:321-322` 的注释正是为这个场景写的："流式输出中可能出现在数学公式中间被截断，导致 remark-math 解析失败。ErrorBoundary 在 Markdown 解析异常时降级为纯文本，避免整个消息白屏。"——设计意图是"流式中间态降级"，但实现结果是"**永久**降级"：流结束后 `content` 已是合法 Markdown，`MarkdownRenderer` 仍走 `this.state.hasError` 分支渲染 `{this.props.content}` 纯文本（`:337-343`），无任何自愈路径。

触发条件在真实使用中不罕见：模型输出 `$$...$$` 公式时正好在 chunk 边界被截断（`isComplete` 判定在 `:468-473` 只覆盖 `language-svg` 代码块，不覆盖数学公式）。

### S7-3 Flow 文档（Markdown / DOCX）的批注拖动位置**永不持久化**，与 PDF 侧行为不一致

`FlowAnnotationLayer.tsx:56-70` 的 `update()`：

```
if (patch.position) { setOverrides(...本地 state...); }
const { position: _position, ...persistentPatch } = patch;
if (Object.keys(persistentPatch).length > 0) { onUpdate(annotation.id, persistentPatch); }
```

`position` 被无条件剥掉，只写进组件本地 `overrides`，**永不进入 `onUpdate`**。而 `TranslatePopup.tsx:55-64` 与 `CommentPopup.tsx:40-49` 的 `useDrag` 都是通过 `onUpdate({ position: {...} })` 上报位移的——在 PDF 侧这条路径由 `PdfAnnotations.tsx:88-96` 的 `onMove` 持久化，在 Flow 侧被 `update()` 吞掉。

后果：Markdown / DOCX 文档里拖动翻译浮层或批注浮层，视觉上跟手，但切 tab / 重载应用后回到块锚点的默认位置（`FlowAnnotationLayer.tsx:94-101` 的 `fallback` 由 `getBoundingClientRect` 实时算出）。用户会理解为"位置没保存"。

附带：`FlowAnnotationLayer` 的标记 `<button>`（`:105-134`）没有接 `useDrag`，所以 Flow 侧的**标记本身不可拖动**（PDF 侧 `AnnotationMarker` 可拖）。这两条加起来是同一交互在两条链路上的行为分叉。

### S7-4 `FlowDocumentFrame` 两处全文档 DOM 扫描：渲染期一次 + 滚动每 120ms 一次

**渲染期**：`FlowDocumentFrame.tsx:198-208` 的 effect 依赖数组含 `children`。`children` 是 `MarkdownViewer.tsx:264-282` / `DocxViewer.tsx:78-99` 每次 render 新建的 React 元素（JSX 表达式天然每次返回新对象）→ 该 effect **每次 render 都重跑**：`container.querySelectorAll("[data-block-id]")` 全量扫描 + `classList.add/remove`。大 Markdown 文档（数千块）下这是每次 render 一次全文档遍历。

**滚动期**：`handleScroll`（`:238-273`）120ms 防抖后同样 `querySelectorAll("[data-block-id]")`，并对每个块调 `getBoundingClientRect()` 直到找到第一个 `bottom > containerRect.top + 72` 的块——即一次强制同步布局，块数越多越贵。且防抖窗口内连续滚动会不断重置定时器，长文档快速滚动时实际是每 120ms 一次全量布局。

### S7-5 `AiChatPanel` 让**所有历史消息**的 `MarkdownRenderer.memo` 失效（补全 S5-11 的机制）

`AiChatPanel.tsx:698-709`：每条 assistant 消息的 JSX 里内联调用 `validateMessageCitations(activeSession, message)` 并传内联箭头 `onCitationClick`。核实 `citations.ts:125-150`：该函数 `collectSessionEvidence(session)` 先扫整会话消息建证据表，再 `refs.map(...)` **返回新数组**。因此：

- `MarkdownRenderer` 的 `React.memo`（`:504`）与 `citationById` / `citationPlugin` 两个 `useMemo`（`:358-365`）对**每一条**消息都失效——不只是正在流式的那条。`:348-350` 的注释（"包一层 memo：…历史消息不必重跑 react-markdown（解析 + KaTeX 渲染成本高）"）与实际行为相反；
- 成本是 O(N 消息 × E 证据) 每次 render，流式期间每 chunk 触发一次 → O(N²·E)。

同源：`activeSession` 对象每 50ms 换身份 → `turnProcessByMessageId`（`:206-209`，`collectTurnProcess` 全量扫消息）与 `activeFirstUserMessageId`（`:307-310`）每 chunk 重算。

---

## P3

- **S7-6 删除批注时浮层的 unmount cleanup 会向已删除的 id 写回内容。** `PdfAnnotations.tsx:78-82` 的 `onClose` 先 `setOpenPopupId(null)` 再 `onDelete(annotation.id)`；`CommentPopup.tsx:78-86` / `TranslatePopup.tsx:107-115` 的 cleanup 随后调 `onUpdateRef.current({ content, isStreaming:false })`。`handleAnnotationUpdate`（`usePersistence.ts:2553-2564`）是全桶 `list.map`，找不到 id 不会复活批注，但会**重建所有桶** → 触发 S6-1 的全量落盘放大。纯写入放大，无数据损坏。
- **S7-7 `TitleBar.tsx:38-56` 的 `win.onResized` 监听器永不注销。** `.then(({getCurrentWindow}) => { ...; return () => { void unlisten.then(fn => fn?.()); }; })` 的返回值是 Promise 的 resolution value，被丢弃；effect 真正的 cleanup（`:57-59`）只置 `mountedRef.current = false`，`unlisten` 从未调用。StrictMode 开发态双挂载会累积两个监听器；生产下 `TitleBar` 全生命周期只挂载一次，故有界。
- **S7-8 `LinkPreviewPopup` 不调 `page.cleanup()`。** `:186-189` 注释说"页面代理与 viewer 共享，viewer 的 PdfPage 自行管理其渲染资源的释放节奏"——这仅当 viewer 也渲染过该页时成立。预览一个渲染窗口外的页时，该页的字体 / 图片 / operator-list 无人释放；上限 10 个固化预览（`useLinkPreviews`）可同时常驻。
- **S7-9 `FlowDocumentFrame.tsx:347-356` 在 `setFontScale` updater 内部 `setTimeout(reportState)`。** updater 内的副作用；`main.tsx` 启用了 `React.StrictMode`，updater 会被双调用 → 两次状态上报。
- **S7-10 `PdfPage.tsx:796 / 803-805` 的兜底默认值每次 render 新建。** `annotations || []`、`onUpdate || (() => {})`、`onDelete || (() => {})`、`onExplainClick || (() => {})` → `PdfAnnotations` 的 `pageAnnotations` useMemo（`PdfAnnotations.tsx:44-53`）每 render 失效。因 `PdfAnnotations` 本身未 memo，属叠加而非独立缺陷。
- **S7-11 `SettingsModal.tsx:181-202` 的重置 effect 依赖 `[initialSettings, open]`。** App 传的是 `settings` state（`App.tsx:1915`）。弹窗打开期间 `settings` 身份一变就会重置全部草稿：当前页、测试结果、备份状态，以及 `draftApiKeysRef.current`（`:199-201` 被重置为只含当前平台空串）。当前有遮罩挡住大部分触发路径，且 `handleLayoutChange` 有 `settingsLoaded` 守卫，实际暴露面窄。

---

## 已核实无问题

- **主题 token 层完整。** `App.css` 的 light 定义 123 个变量、dark 覆盖 121 个，未覆盖的只有 `--font-mono` / `--font-ui`（字体不应随主题变，正确）。`App.css` **变量定义之外零 `#hex`**（awk 逐行确认）。组件 CSS 剩余约 60 处硬编码全部落在主题无关的面上：`AiChatPanel.css:135-173 / 975-1015` 的 `rgba(255,255,255,x)` 叠在 `--accent` 用户气泡上、`FlowDocumentFrame.css:78-80` 的 `color:#292824; background:#fff` 纸张面（与 `PdfPage.css:3` / `PdfViewer.css:424` 的白纸一致）、`FlowAnnotationLayer.css:22-42` 与 `AnnotationMarker.css` 的固定品牌标记色。**结论：dark 主题没有实质缺口**（这条我上一轮按"硬编码数量"初判为风险，实测证伪）。
- **`PageRail` 用了 `setPointerCapture`**（`PageRail.tsx` `onPointerDown`），拖动出窗口也能正确结束——正是 `useDrag`（S6-4）缺的那一步。
- **`PdfPage` 的 canvas 生命周期正确**：`MAX_CANVAS_PIXELS = 16_000_000`（`:20`）按面积降 DPR 且下限 1、离开渲染窗口时 `canvas.width = 0` 释放位图（`:371-382`，注释说明 WebView2 GPU 内存问题）、渲染后 `page.cleanup()`（`:278`）、`renderTaskRef.current?.cancel()` 在 cleanup 中（`:359`）。
- **`useViewportManager` 的 `setPageWrapperRef` 缓存 per-page 回调**（`:386-396`），避免每次 render 重新 attach ref 破坏 IntersectionObserver——这条与 S7-1 的其他环节形成对照，说明作者对引用身份有意识，只是漏了 `tabs` 根对象那一层。
- **`MarkdownViewer` / `DocxViewer` 的加载 effect** 只依赖 `filePath` 并带 `cancelled` 守卫；`MarkdownViewer` 的资源加载有 `cancelled` + `URL.revokeObjectURL` + `setObjectUrl(undefined)` 三重清理。
- **`DocumentViewer` 的分发正确**：`lazy` + `Suspense` 按格式路由，`useImperativeHandle` 按 `location.kind` 分派到 `pdfRef` / `flowRef`。
- **`Icon.tsx`（843 行）** 是纯静态 `ICON_PATHS` 表 + 单个无状态组件，无副作用、无 memo 需求。
- **弹窗类组件的焦点与忙碌态处理**：`PrintModal` 的 `closeOnEscape: busy === null`、`CustomInterpretModal` 禁用 Escape + 手动把焦点从 `useModal` 的陷阱拉回 textarea（`:66-70` 注释解释了原因）、`IconSelect` 的 Escape `stopPropagation` 避免误关整个设置弹窗、`PageJumpPanel` 同理。
- **`ToolCallsIndicator` / `ThinkingIndicator`** 的"用户手动开合优先于自动态"（`override ?? autoExpanded`）逻辑正确。

---

## 与前序阶段的交叉引用

- **S7-1** 与 **S6-2 / S6-9 / S6-10 / S5-11** 同属"引用身份不稳定击穿 memo 链"，但 **S7-1 是唯一一条在无 AI 流式时也成立的**，且根因在 `useTabs` 的 `handleViewerStateChange` 缺值相等守卫。修 S6-2（改传 `visibleTabSessions`）**不会**消除 S7-1；两者需分别处理，且 S7-1 的修复面更小（给 `updateTabs` 加值相等早退，或让 App 层从 `tabs` 解构出稳定回调而非依赖根对象）。
- **S7-3** 与 **S6-1**（8 个批注写入器重建全部桶）叠加：Flow 侧拖动虽然不落盘，但 `update()` 里的 `onUpdate` 仍会触发全桶重建。
- **S7-5** 是 **S5-11** 的机制补全：S5-11 只指出"memo 失效"，实测确认失效范围是**全部历史消息**而非仅流式消息，且每次 render 重建整会话证据表。
- **S7-2** 与 **S5-16**（`stripCitationMarkers` 改写代码块空格）同属"AI 回答渲染链路的边界处理"，但 S7-2 的后果是不可恢复的。
- **S7-6** 与 **S6-1** 同源；**S7-8** 与 **S5-6**（打印栅格路径 `PDFDocumentProxy` 不 destroy）同属"pdf.js 资源释放不完整"。
- **S7-10** 与 **S6-9**（8 个 hook 返回非 memo 对象）同类，属"默认值兜底制造新引用"这一子模式。
