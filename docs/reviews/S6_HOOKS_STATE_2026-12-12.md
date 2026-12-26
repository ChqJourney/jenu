# S6 · Hooks 与状态深审

**日期**：2026-12-12
**提交**：`a7edc4e`（工作区干净）
**范围**：`src/hooks/` 全部 20 个非测试文件 / 7,179 行（`usePersistence` 2,910 / `useTabs` 793 / `useViewportManager` 424 / `useSearchDomain` 326 / `useZoomAnchor` 287 / `useLinkPreviews` 283 / `useTabRestore` 268 / `useRightPanelLayout` 239 / `useScrollPageSync` 237 / `useRecentFiles` 193 / `usePdfDocument` 166 / `useImageAttachments` 143 / `useFileDrop` 139 / `useStreaming` 134 / `useDictionaryStatus` 125 / `useDrag` 117 / `useClampedPopupPosition` 106 / `useModal` 100 / `useWordLookup` 87 / `usePanScroll` 66 / `useSplitView` 36）；连带核对 `App.tsx`、`PdfViewer.tsx`、`PdfPage.tsx` 的消费点，以及 `services/memoryBudget.ts`。
**性质**：只读审查，未修改任何代码。
**评级**：**B+** —— 这是全项目状态正确性最扎实的部分：竞态守卫、single-flight、脏标记 revision 比对、休眠预算都有明确的设计意图且注释与实现一致，82 个 `usePersistence` 用例覆盖了去重 / 末轮 / 中止竞态 / 图片回放 / 记忆回滚 / flush 上限。问题集中在**引用身份纪律不一致**与**写入放大**两类，另有 1 条"单页加载失败拖垮整条滚动链路"的边界。

---

## 结论速览

| 级别 | 数量 | 编号         |
| ---- | ---- | ------------ |
| P0   | 0    | —            |
| P1   | 0    | —            |
| P2   | 5    | S6-1 ~ S6-5  |
| P3   | 9    | S6-6 ~ S6-14 |

---

## P2

### S6-1 11 个批注写入器中 8 个重建全部桶：改一份文档的一个批注，会把**所有已打开文档**标脏并落盘

**位置**：`src/hooks/usePersistence.ts:2284`、`:2306`、`:2356`、`:2556`、`:2602`、`:2643`、`:2727`、`:2816`（全桶重建）对照 `:2254`、`:2274`、`:2435`（单桶写入）

`setAnnotationsByHash`（`:218-236`）的核心设计是**按桶做引用比对**来决定标脏：

```ts
const hashes = new Set([...Object.keys(prev), ...Object.keys(next)]);
for (const hash of hashes) {
  if (next[hash] === prev[hash]) continue;   // ← 只有引用变了才标脏
  dirtyHashesRef.current.add(hash);
  annotationRevisionsRef.current.set(hash, ...);
}
```

这个门槛只有在写入器**保持未变更桶的数组引用**时才生效。3 个写入器做对了（`handleAddToStash` / `handleAddComment` / `handleSelectionAction`：`return { ...prev, [fileHash]: [...list, x] }`，其余桶原样透传）。另外 8 个全部是：

```ts
const next: Record<string, Annotation[]> = {};
for (const [hash, list] of Object.entries(prev)) {
  next[hash] = list.map(...)   // 或 list.filter(...)
}
return next;
```

`Array.prototype.map` / `filter` **无条件返回新数组**，于是 `next[hash] !== prev[hash]` 对每一个桶恒成立。后果：

- `handleUpdateStash`（`:2812-2824`）在用户**每次按键**编辑暂存文本时触发 → 每次按键把 N 个已打开文档全部标脏并递增 revision → 500ms 防抖后对 N 个文件各发一次 `savePdfData`（含 JSON 序列化 + IPC + 原子写）。打开 10 份标准时，编辑一个暂存片段的输入过程会持续产生 10 份文档的写盘。
- `handleAnnotationUpdate`（`:2553-2564`）在拖动批注浮层时同理。
- `handleAnnotationDelete` / `handleDeleteSession` / `handleReinterpretSession` / `handleRemoveStash` / `handleClearStashes` / `handleCustomInterpret` 同理，只是一次性的。

**不是数据正确性问题**（每次落盘的都是最新快照，`flushPendingSaves` 的两轮上限也不会因此漏数据），是纯粹的写入放大。修复面很小：8 个写入器改成只在目标桶变化时新建数组（`if (changed) next[hash] = ...; else next[hash] = list`），或给 `setAnnotationsByHash` 补一层"内容等价则复用引用"的归一化。

---

### S6-2 `sessions` 全量数组直接传给每个 `memo(PdfPage)`，流式期间每 50ms 让**所有页**重渲染

**位置**：`src/App.tsx:1663` → `src/components/PdfViewer.tsx:1334` → `src/components/PdfPage.tsx:130` / `:802` / `:826`

链路是：`persistence.sessions`（全量数组，**未按可见 tab 过滤**）→ `PdfViewer` 的 `sessions` prop → 连续模式下 `Array.from({ length: numPages })` 生成的每一个 `PdfPage`（`:1315-1341`）→ 转发给 `PdfAnnotations`（`:802`，用于内联解读结果与生成中态）。

`PdfPage` 是 `export default memo(PdfPage)`（`:826`），而 `sessions` 在流式期间由 `STREAM_FLUSH_INTERVAL = 50`（`usePersistence.ts:85`）驱动、每 50ms 换一个新数组。`memo` 的浅比较必然失败 → **每一页都重跑 render 函数**。

量化：500 页的标准文档，一次解读流式期间约 500 × 20 次/秒 = **10,000 次组件 render/秒**。`shouldRender` 只门控 canvas 绘制，不阻止 React 执行 render 与 diff。

值得对照的是：`usePersistence` 已经算好了 `visibleTabSessions`（`:536-539`，按 `visibleFileHashes` 过滤）与 `focusedTabSessions`（`:548-555`），且 `annotations` 走的正是过滤后的 `visibleTabAnnotations`（`App.tsx:1661`）。只有 `sessions` 用了全量。修复方向：传 `visibleTabSessions`，或进一步按页切出该页关联的会话。

**补充判断**：`handleAnnotationDelete` / `handleInterruptSession` / `handleDeleteSession` 同样依赖 `sessions` 状态（`:2609-2617`、`:2525-2542`、`:2650-2657`），身份每 50ms 变一次，理论上也会击穿 `PdfPage` 的 memo——但在这条链路上 `sessions` 本身已经是更早的失效点，所以这不是独立问题（详见 S6-10）。

---

### S6-3 任何一页 `getPage` 失败都会让 `isJumpingRef` 永久为 true：页码冻结、滚动位置不再上报、分屏 auto-fit 永不执行

**位置**：`src/hooks/useTabRestore.ts:190-197`、`:230-233`；`src/hooks/useViewportManager.ts:181-184`；`src/components/PdfPage.tsx:199-201`；`src/hooks/useScrollPageSync.ts:106-107`、`:112-113`

`useTabRestore` 的跳转前置条件是"目标页及之前所有页的视口都已知"：

```ts
const ready = hasViewportsUpTo(pageViewports, Math.min(pending, numPages)); // :190
if (!ready) {
  isJumpingRef.current = true;
  return;
} // :194-197
```

无 pending 的挂载恢复路径更严格，要求**全部**页（`:230`）。

而两条视口加载路径对单页失败都是"跳过"而非"标记不可用"：

- `useViewportManager.loadPages`（`:181-184`）：`catch` → `logError` → `return null`，随后 `settled.filter(e => e !== null)` 丢弃；
- `PdfPage` 自加载（`:199-201`）：`catch` → `error(...)`，**不调用 `onViewportLoaded`**。

只要文档里有任意一页 `pdf.getPage(i)` 抛错（部分损坏的下载、单页 xref 畸形、该页加密），`pageViewports` 就永远缺这一项，`hasViewportsUpTo` 永远返回 false，`isJumpingRef.current = true` 从此不再复位。连锁后果：

1. `useScrollPageSync.computeAndSyncPage` 在 `:112-113` 直接 `return pageNumRef.current` → **滚动时页码永远不变**；
2. `scheduleSettle`（`:170-191`）在锁持有时重试，`MAX_SETTLE_ATTEMPTS = 100`（`:106-107`）耗尽（约 10 秒）后彻底放弃 → **`onStateChange`（scrollTop 上报）此后不再触发**，tab 记录里的滚动位置不再更新；
3. `hasRestoredRef` 永远为 false → `onMountRestored` 永不触发 → PdfViewer 的 `autoFitToWidth`（进入并排时的一次性 fit-to-width）**永不执行**。

触发条件是"跳转到损坏页之后"或"顶替激活一个 `pageNum` 为 undefined 的 tab"，不算日常路径，但一份带坏页的 PDF 会让这三个功能同时静默失效，且用户没有任何提示。修复方向：让 `hasViewportsUpTo` 对"已尝试且失败"的页视为满足（记录失败集合），或给锁加超时兜底释放。

---

### S6-4 `useDrag` 未使用 pointer capture：在窗口外松开鼠标不会结束拖拽，监听器残留且下一次移动继续拖

**位置**：`src/hooks/useDrag.ts:96-107`（mousedown 挂 window 监听）、`:71-81`（mouseup 收尾）、`:110-115`（仅卸载清理）

`handleMouseDown` 在 `window` 上挂 `mousemove` / `mouseup`，没有 `setPointerCapture`，也没有 `mouseleave` / `blur` 兜底。浏览器只在指针仍处于文档内时才向 `window` 派发 `mouseup`——把浮层拖到窗口外（或 Tauri 窗口外）松开时，`handleMouseUp` 不会被调用：

- `draggingRef.current` 保持 `true`；
- 两个 window 监听器继续挂着；
- 鼠标回到窗口内移动时，`handleMouseMove` 继续按增量回调 `onMove`，**浮层跟着光标跳**。

受影响的是所有可拖动浮层（翻译批注、comment 浮层、链接预览小窗、InterpretPopup）与 `usePanScroll` 的手型平移。卸载清理（`:110-115`）只覆盖组件卸载，不覆盖"拖拽未正常结束"。修复方向：`mousedown` 时 `target.setPointerCapture(e.pointerId)` 并改用 `pointermove` / `pointerup`，或补 `window.blur` 兜底收尾。

---

### S6-5 全文搜索逐页串行抽取文本，且不复用工具层的 `pageTextCache`：搜索与 Agent Tools 各扫一遍全文

**位置**：`src/hooks/useSearchDomain.ts:211-243`

```ts
for (let p = 1; p <= numPages; p++) {
  const page = await pdf.getPage(p);          // 串行
  const pageViewport = page.getViewport({ scale: 1 });
  const textContent = await page.getTextContent();   // 串行，2 次 await/页
  ...
}
```

- **串行**：500 页文档 = 1000 次顺序 await，期间 UI 只有 `searchLoading` 转圈，无进度、无"已扫 N 页"反馈。`cancelled` 检查能中断，但已完成的页白跑。
- **重复抽取**：`services/pdfTools.ts` 的搜索工具走 `pageTextCache`（S5-14 已记录该缓存本身缓存 rejected promise、且 `loadDoc` 无并发去重），`useSearchDomain` 完全不走它，自己再抽一遍。同一份文档"Ctrl+F 搜一次"与"让模型搜一次"要付两遍全文抽取成本。

顺带：`buildPageTextIndex`（`:97-100`）用 `convertToViewportPoint` + `baselineY - height` 的简化模型算 PDF 空间坐标，旋转页未走 `services/pdfReferences.ts` 那套完整坐标转换（注释里明确写了"旋转页使用完整坐标转换"）。标准文档中旋转页不常见，但这是个已知的不一致。

---

## P3

### S6-6 `useDictionaryStatus` 的 Context value 未 memo 化，且进度监听缺 `cancelled` 守卫

**位置**：`src/hooks/useDictionaryStatus.tsx:95-102`、`:57-77`

`const value: UseDictionaryStatusResult = { status, progress, downloading, error, startDownload, refresh };` 是每次 render 新建的对象字面量 → Provider 任意一次 render 都会让**所有** `useDictionaryStatus()` 消费者重渲染。下载期间 `progress` 高频更新，消费者（`TitleBarToggles`、`SettingsModal`）跟着抖。

另外 `:57-77` 的 `onDownloadProgress(...).then((unlisten) => { unlistenRef.current = unlisten; })` 没有 `cancelled` 标志：如果 effect 在 `.then` 落地前就重跑/卸载，cleanup 看到 `unlistenRef.current === null` 什么都不做，随后新赋的 `unlisten` 永远不会被调用 → **监听器泄漏**。同文件的 `useFileDrop.ts:104-112` 把这个模式做对了（`cancelled` + `.then` 内立即 `unsub()`），两者应当统一。

`startDownload`（`:79-92`）也没有单飞守卫，只靠 UI 按钮 disabled（与 S2-13 同源）。

### S6-7 两个文件在 render 期写 ref，与同目录 `usePdfDocument` 明确写下的规则相反

**位置**：`src/hooks/useModal.ts:32-35`；`src/hooks/useRightPanelLayout.ts:40`；对照 `src/hooks/usePdfDocument.ts:63-67`

`usePdfDocument` 的注释写得很明确：

> Synced in an effect (not during render) per the React concurrent-mode rule against render-phase ref writes.

但 `useModal` 直接 `onCloseRef.current = onClose; closeOnEscapeRef.current = closeOnEscape;`（`:32-35`），`useRightPanelLayout` 直接 `rightPanelWidthRef.current = rightPanelWidth;`（`:40`）。并发渲染下被丢弃的 render 也会写 ref，可能留下未提交的旧值。实际影响小（两处写入的都是幂等的最新 props/派生值），但同一目录里两种相反做法并存，后续维护者无从判断哪个是规范。

### S6-8 `useClampedPopupPosition` 的 `eslint-disable` 注释位置错误（确认 S0 B0-2），并收窄其附带风险

**位置**：`src/hooks/useClampedPopupPosition.ts:94`（注释）vs 实际告警 `102:5`

实跑 `npx eslint src/hooks/useClampedPopupPosition.ts` 确认：

```
102:5  warning  React Hook useLayoutEffect has a spread element in its dependency array.
              This means we can't statically verify whether you've passed the correct dependencies
```

注释在第 94 行（`// eslint-disable-next-line ...`），只覆盖第 95 行的 `}, [`，而告警报在第 102 行的 `]);`——**等于没写**。而且注释想压的规则也不对：作者以为要压的是 `exhaustive-deps` 的"缺依赖"，实际告警是"依赖数组里有展开元素"。

**修正 S0 B0-2 的附带判断**：S0 提到"`...extraDeps` 展开进依赖数组，4 个调用方若传变长数组会触发 React 警告"。逐个核对 4 个调用点，**全部是定长数组**：`TranslatePopup.tsx:68-74`（`[localContent, isStreaming]`）、`CommentPopup.tsx:54-60`（`[localContent]`）、`WordTooltip.tsx:27` 与 `InterpretPopup.tsx:50`（用默认值 `[]`）。运行时不会有问题，剩余的只是这一条无法被 lint 静态校验的隐患。

另：`setPos(clampPopupPosition(...))`（`:83-93`）无条件写入新对象，`pos` 引用每次都变，wrapper 尺寸不变时也会让弹层多渲染一次。

### S6-9 8 个 hook 返回非 memo 对象/元组，与另外 7 个刻意 memo 的 hook 不一致

**位置**：`useZoomAnchor.ts:286`、`useSearchDomain.ts:313`、`useLinkPreviews.ts:274`、`useDrag.ts:117`、`usePanScroll.ts:63`、`useImageAttachments.ts:139`、`useFileDrop.ts:132`、`useWordLookup.ts:87`（元组）

对照组都写了 `useMemo` 并附了理由注释：`useTabs.ts:750`、`usePersistence.ts:2829`、`useStreaming.ts:130`、`useViewportManager.ts:400`、`useRightPanelLayout.ts:214`、`useRecentFiles.ts:165`、`useSplitView.ts:28`。

实际影响按消费方式分化：

- `useDrag` 的 `handlers: { onMouseDown }` 是新对象，而 `usePanScroll` 把它放进 `useCallback` 依赖（`usePanScroll.ts:57-62` 的 `[active, getContainer, dragHandlers]`）→ **`onMouseDownCapture` 每次渲染重建**，虽然 `getContainer` / `active` 本身稳定。这是唯一一处真正击穿了依赖链的。
- `useWordLookup` 返回元组 `[state, show, hide]`，元组身份每次都变；`show` / `hide` 本身是稳定的 `useCallback`，但若消费者把整个元组放进依赖会失效。
- 其余 6 个目前都被消费方解构使用，暂未出问题，但它们处在与已 memo 的 hook 完全相同的调用位置，是随时会踩的隐患。

### S6-10 依赖 `sessions` 状态的回调每 50ms 换身份，与 `usePersistence:2826-2828` 注释承诺的目标相悖

**位置**：`src/hooks/usePersistence.ts:2525-2542`（`handleInterruptSession`）、`:2609-2617`（`handleAnnotationDelete`）、`:2650-2657`（`handleDeleteSession`）、`:2809`（`abortSessionsForTab`）

返回对象前的注释写：

> 返回对象用 useMemo 固定引用：流式输出期间 sessions 高频变化，若每次渲染都返回新对象，App 层依赖 persistence 的回调会全部重建，击穿 PdfViewer / PdfPage 的 memo

但四个回调的依赖数组里直接写着 `sessions`（或经由 `handleInterruptSession` 间接依赖），所以它们本身每 50ms 重建一次，`useMemo` 的引用固定只对"依赖里没写 `sessions` 的成员"生效。`App.tsx:472-489` 的解构注释说明了作者已经意识到这点并做了规避（把稳定的成员解构成别名），但 `persistence.handleInterruptSession` / `handleAnnotationDelete` / `handleDeleteSession` 仍以 `persistence.xxx` 形式直接作为 prop 传递（`App.tsx:1667`、`:1710`、`:1745`、`:1747`、`:1785`、`:1845`、`:1885`、`:1887`）。

**为什么没有升级为 P2**：`AiChatPanel` 没有 `memo` 包装（只有 `PdfPage.tsx:826` 一处 `memo`），所以右栏面板无论如何都会随 App 重渲染；而 `PdfPage` 的 memo 已经被 `sessions` prop 本身击穿（S6-2）。这四个回调的抖动不是当前链路上的瓶颈点，修 S6-2 之后它们就会变成新的瓶颈。

### S6-11 `updateLastPage` / `updateLastLocation` 成对调用造成双写，且退出 flush 不 await

**位置**：`src/hooks/useRecentFiles.ts:140-163`；`src/App.tsx:799-820`、`:1005-1012`、`:217-220`

每次调用 `update()` 都会 `commitRecentFiles(next)` + `void saveRecentFiles(next)`（`:97-103`）。`App` 在三个地方对同一个 tab 连续调用 `updateLastPage` 和 `updateLastLocation`，于是：

- 退出 flush（`App.tsx:799-820`）对 N 个 tab 各发 2 次 `saveRecentFiles`，共 2N 次全量 JSON 写入；
- 两次写入内容只差一个字段，`readingLocation` 那次完全覆盖前一次的结果。

另外退出路径只 `await persistence.flushPendingSaves()`，`saveRecentFiles` 是 fire-and-forget（`void`），关窗时可能还没落盘。`update` 加一层"合并同一 tick 的多次变更"或把 `saveRecentFiles` 纳入 `flushPendingSaves` 即可。

### S6-12 `usePdfDocument` 的错误文案未走 i18n，且原样内插 pdfjs 错误对象

**位置**：`src/hooks/usePdfDocument.ts:105-110`

`setError(\`Failed to load PDF: ${err}\`)`——其他所有面向用户的文案都走 `i18n.t`（`useTabs`的`tab.openFailed`、`useImageAttachments`的`chat.imageLoadFailed`），这里是唯一的英文硬编码，且直接内插 `err`（pdfjs 的 `MissingPDFException`/`PasswordException` 等对象，`toString` 结果不稳定）。用户看到的字符串不可本地化也不可预测。

### S6-13 `useLinkPreviews` 在 state updater 内自增计数器

**位置**：`src/hooks/useLinkPreviews.ts:201-219`

```ts
setPreviews((prev) => {
  const pinned = prev.filter((p) => p.pinned);
  if (pinned.length >= MAX_LINK_PREVIEWS) return prev;
  idCounterRef.current += 1;        // ← updater 内的副作用
  return [...pinned, { id: `link-preview-${idCounterRef.current}`, ... }];
});
```

updater 必须是纯函数。React StrictMode 开发模式会双调用 updater，计数器多跳一次（ID 仍唯一，所以当前无害）；但若将来有并发特性让 updater 被丢弃重放，ID 分配就不可预测。同文件 `previewsRef` 同步（`:159-162`）已按规范放在 effect 里。

### S6-14 `useWordLookup` 同词不重定位

**位置**：`src/hooks/useWordLookup.ts:38-40`

`if (word === currentWordRef.current) return;`——同一个词再次悬停时（文档滚动后位置变了、或者刚被 `hide()` 又移回）不会更新 tooltip 的 x/y。`hide()` 已把 `currentWordRef.current` 置空，所以"移开再移回"没问题；真正丢失的是"滚动后鼠标仍在同一个词上、坐标已变"这一种，tooltip 会停在旧坐标。

---

## 已核实无问题

**`useStreaming`**：返回对象 memo 化（`:130-133`）且四个成员都是 `useCallback([])`，这是 `usePersistence.runSessionStream` 能保持稳定的关键——核实成立。`:86-95` 那段"中止发生在两次 chunk 之间时 for-await 直接退出、循环体内的 aborted 检查执行不到，必须在循环外补触发 onAbort"的推理是对的，且 `runOneRound` 的 Promise 确实依赖它才能 settle（否则 `toolSession` 静默泄漏）。

**`usePersistence` 的测试覆盖**：82 个用例，远比按关键词统计的结果乐观——`deduplicates identical tool calls within a response`（`seenCalls`）、`forces a final no-tools round when maxRounds is reached`（末轮 / `isLastChance`）、`skips new cards at capacity but still allows manual updates`（`MEMORY_CAPACITY`）、`migrates before recall and preserves a free-question anchor` 与 `rolls back the optimistic card migration when rekey fails`（记忆迁移与回滚）、`中止后立即追问：旧 loop 迟到收尾不误伤新 loop`、`工具执行中途中止：未执行的 toolCalls 补写占位 tool 消息`、`追问回放时为历史遗留的悬空 toolCalls 补占位 tool 消息`、`截图工具结果落盘并作为合成 user 图片消息注入下一轮`、`bounds flush to two rounds while sessions keep changing`、`保存失败保留脏标记，后端恢复后 flush 重试落盘` 全部有对应用例。

**持久化调度**：`enqueueKeyedTask`（`:177-189`）的自引用 `tracked` 在 `.finally` 回调里读取，回调异步执行所以不会撞 TDZ；队列清理用 `queues.get(key) === tracked` 比对，同 key 后续任务已入队时不会误删。`persistDirtyHashes`（`:591-644`）的 revision 快照比对 + `loadedFileHashesRef` 门槛（"加载失败的 hash 永不保存"）是防"加载失败→空数据覆盖写回"的关键，设计正确。`loadPdfFile`（`:742-795`）的 single-flight + "磁盘只作基底、当前内存同 id 项优先"合并逻辑正确。

**Agent loop**：`buildApiMessages`（`:1291-1360`）为悬空 toolCalls 补占位 tool 消息的自愈逻辑，以及截图合成 user 消息"插入点必须落在该 tool 批次末尾"（`:1398-1428`，DeepSeek 校验 tool 消息必须紧跟 assistant）都核实正确。`finally` 里 `agentLoopAbortRef.delete(messageId)` + `toolSession.dispose()` 配对完整；abort 回调按 `messageId` 而非 `session.id` 键控的注释（`:350-356`）与实现一致。

**`useTabs`**：`planWake` / `selectHibernateCandidates` 的保护集合（active / secondary / 有流式会话 / 5 分钟内激活 / 共享路径不释放字节）完整。`addTab` 的 `openCommitQueueRef` 串行化临界区无死锁（`releaseCommit` 在 Promise executor 内同步赋值，try/finally 保证释放；`previousCommit` 是永不 reject 的 Promise）；路径去重优先于一切 I/O；`pendingOpens` 防并发重复打开；`setOpeningPaths` 重复 push 由各自 finally 对称移除。`activeTab`（`:214`）用 `tabs.find` 返回同一对象引用，身份稳定，不需要 memo。

**`useTabRestore`**：同页 pending 早退（`:175-184`，避免把连续模式滚动位置吸附到页顶丢失页内偏移）与 `pendingGotoPdfY` 存在时强制执行（引用精确跳转）的区分正确；`didInitRef` 只应用一次 `initialState` 的设计有明确理由。

**`useZoomAnchor`**：`zoomTo` 用 **clamped** 目标与当前 scale 比较（`:229`），避免在 min/max 边界"锁置位但 scale 没变 → 恢复 effect 永不触发 → 缩放锁卡死"的已知缺陷。`scaleRef` / `onRestoredRef` 的 ref 化让回调身份稳定。

**`useScrollPageSync`**：12px 死区防页码抖动、IntersectionObserver ratio 跳过离屏页（避免每次 scroll 触发 O(numPages) 次 `getBoundingClientRect`）、停息后重试收敛并带 100 次上限，三者配合自洽。

**`useViewportManager`**：`pageViewports` 在 scale 变化时不清空（避免 400px 占位塌缩）、尺寸未变时保留对象身份（让 memo 子组件跳过渲染）、`viewportsForScale` 只由 preload 批量翻转而单页 `ensureViewport` 不翻转——三条例外都有对应注释且实现一致。stale-scale 结果丢弃（`reportViewportLoaded` 的 `forScale !== liveScaleRef.current`）正确。

**`useFileDrop`**：`cancelled` 守卫 + `.then` 内立即 `unsub()`、看门狗（1.5s 事件流停顿 / window blur 兜底隐藏遮罩）、批量拖放串行打开（避免并行叠加内存峰值），三处都正确。

**`useModal`**：焦点陷阱只拦首尾两个可聚焦元素（`:71-78`），焦点还原有 `content?.contains(document.activeElement)` 前置条件（避免焦点已被外部抢走时错误还原），`onClose` / `closeOnEscape` 走 ref 使 effect 只在 `open` 切换时重跑（避免父组件内联回调导致输入过程焦点被打断）。

**`useImageAttachments`**：`URL.revokeObjectURL` 覆盖四条路径——`append` 拒绝项、`remove`、`clear`、卸载（`:38-42`）。`limitNotifiedRef` 只提示一次并在降到上限以下时复位。

**`useRecentFiles`**：load 在飞期间的本地变更优先（磁盘只补齐本地没有的路径，`:65-76`），避免慢加载覆盖用户刚做的固定/删除。`normalizeRecentFiles` 的"超上限固定条目降级回未固定参与时间淘汰"逻辑与注释一致。

**`useRightPanelLayout` 无循环**：`App.tsx:112-126` 的 `handleLayoutChange` 是 `useCallback`，且内部有 `prev.rightPanelVisible === layout.visible && prev.rightPanelWidth === layout.width` 的值相等守卫 → 即使 `initialLayout` 每次 render 是新对象，`:102-114` 的同步 effect 也会早退，`:120-126` / `:129-143` 不会形成"写设置 → 重渲染 → 再写"的循环。宽度统一 `Math.round`（避免 u32 反序列化失败）的注释与实现一致。

---

## 与前序阶段的交叉引用

- **S6-1 / S6-2 / S6-9 / S6-10** 与 **S5-11**（`AiChatPanel` 每次 render 新建 `citations` 数组 + 内联 `onCitationClick` → `MarkdownRenderer.memo` 失效）同属一类：**引用身份不稳定击穿 memo 链**。S5-11 在组件内，S6 这四条在 hook→组件边界。修 S6-2 之后 S6-10 会成为新的瓶颈点，两者应一起排。
- **S6-3** 与 **S5-4**（工具执行无超时无取消）、**S3-3 / S3-4**（TTFB 无超时、取消竞态）同属"单个慢/失败环节拖垮整条链路且无兜底"。
- **S6-5** 与 **S5-14**（`pageTextCache` 缓存 rejected promise + `loadDoc` 无并发去重）同源：搜索与工具各扫一遍全文，且两边的缓存都不健壮。
- **S6-6** 与 **S2-13**（词典下载无单飞/取消）同源，`startDownload` 的单飞缺失在 hook 层确认。
- **S6-8** 确认并**收窄** **S0 B0-2**：告警位置与规则都判断错了，但 4 个调用点的 `extraDeps` 全是定长数组，附带风险不成立。
- **S6-11** 与 **S0 B0-3 / S1-6**（`format:check` 未接入任何 workflow）同类：写盘路径缺少节流与门禁。
