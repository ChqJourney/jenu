# S8 · 测试体系审计

> 日期：2026-12-12
> 范围：前端单测（Vitest）、E2E（Playwright）、Rust 测试、测试基础设施（setup / mock / 夹具）、CI 门禁
> 性质：**只读审计，未修改任何业务代码**
> 前序：S0–S7 已完成

---

## 0. 结论摘要

| 项             | 结果                 |
| -------------- | -------------------- |
| 阶段评级       | **B-**               |
| 新增 P0        | 0                    |
| 新增 P1        | 1（S8-1 测试不稳定） |
| 新增 P2        | 5                    |
| 累计（跨阶段） | P0 × 1、P1 × 6       |

测试体系的**资产厚度是真实优势**：81 个单测文件 / 993 用例、Rust 167 测试、E2E 63 用例、零 skip / 零 ignore / 零快照。Rust 端 167/167 全绿且断言密度高。

但本阶段发现一个**此前未记录的结构性问题**：单测在默认并发下**稳定失败 3 个用例**，单并发全绿。S0 基线记录的「993 全绿」只在当时的机器负载下成立。这不是代码回归，而是测试设计对 `React.lazy` 重型模块的时序假设过强。

同时确认：已发现的 1 个 P0 与 5 个 P1 中，**没有一个被现有测试覆盖**——这正是测试体系最核心的缺口。

---

## 1. 测试资产实测

### 1.1 规模与分布

| 层                   | 数量  | 状态                                              |
| -------------------- | ----- | ------------------------------------------------- |
| 前端单测文件         | 81    | 并发下 3 失败 / 单并发全绿                        |
| 前端单测用例         | 993   | 同上                                              |
| Rust 测试            | 167   | **167 passed / 0 failed**（1.09s）                |
| E2E spec             | 18    | S0 实测 chromium 63 passed                        |
| E2E 用例             | 63    | —                                                 |
| 快照测试             | **0** | 无 `toMatchSnapshot` / `toMatchInlineSnapshot`    |
| skip / todo / ignore | **0** | 无 `it.skip` / `xit` / `#[ignore]` / `test.fixme` |

Rust 测试分布（`#[test]` / `#[tokio::test]` 计数）：

| 文件                | 测试数 | 行数量级                   |
| ------------------- | ------ | -------------------------- |
| `lib.rs`            | 87     | 3510 行                    |
| `llm_proxy.rs`      | 40     | 1957 行                    |
| `dictionary.rs`     | 11     | —                          |
| `web_tools.rs`      | 9      | —                          |
| `memory.rs`         | 8      | —                          |
| `backup.rs`         | 4      | —                          |
| `paths.rs`          | 4      | —                          |
| `secure_storage.rs` | 4      | —                          |
| `main.rs`           | 0      | 仅 panic hook 包装，无逻辑 |

前端源码/测试配比：

| 目录         | 源文件 | 测试文件 |
| ------------ | ------ | -------- |
| `components` | 39     | 31       |
| `hooks`      | 21     | 16       |
| `services`   | 34     | 24       |
| `utils`      | 9      | 8        |
| `data`       | 1      | 1        |

### 1.2 已核实无问题项

- **Rust 测试无 ignore、无条件编译跳过**：`grep "#\[ignore\]"` 零命中，167 个测试在任何平台都会执行。
- **E2E 无 fixme / skip**：18 个 spec 全部为有效用例，无挂起测试。
- **Rust 单测实际执行而非仅编译**：`cargo test` 实测 `167 passed; 0 failed`，非 S0 记录复述。
- **无快照测试**：避免了快照腐化导致的「测试通过但断言失效」问题；断言均为显式 `expect`。
- **`cargo clippy --all -- -D warnings`**：S0 实测零 warning（`--all-targets` 亦零 warning）。
- **lint**：`npm run lint` 0 error，仅 1 个 warning（`useClampedPopupPosition.ts:102` 的 spread 依赖数组），与 S6 记录一致。
- **E2E mock 契约完整性较好**：`app.spec.ts:12` 与 `whats-new.spec.ts:30,80` 对未处理命令**抛错**而非静默返回，属于正确做法（见 S8-4 的不一致问题）。

---

## 2. P1 · S8-1 · 单测在默认并发下稳定失败 3 个用例

### 现象

默认并发（`npx vitest run`）连续两次运行，**失败集合完全一致**：

```
FAIL  src/components/InterpretPopup.test.tsx > shows the latest assistant answer inline with source text collapsed
FAIL  src/components/PdfAnnotations.test.tsx > shows inline result and calls onReinterpret for linked session
FAIL  src/components/TranslatePopup.test.tsx > keeps loading spinner below existing content while streaming
Test Files  3 failed | 78 passed (81)
      Tests  3 failed | 990 passed (993)
```

单独运行这 3 个文件：`3 passed (3) / 20 passed (20)`，2.33s。
单并发全量（`--maxWorkers=1`）：`81 passed (81) / 993 passed (993)`，89.35s。

首次带 coverage 的运行只失败 2 个（TranslatePopup、InterpretPopup），第二次失败 3 个 —— 失败集合随负载浮动，但**每次运行都非全绿**。

### 根因

三个失败用例都是同一模式：用默认超时（1000ms）的 `findByText` 等待 `React.lazy` 动态导入的 `MarkdownRenderer`。

```
src/components/TranslatePopup.test.tsx:80-81
  // MarkdownRenderer 已改 React.lazy 懒加载，已有内容异步出现
  expect(await screen.findByText(/已有翻译内容/)).toBeInTheDocument();
```

`src/components/InterpretPopup.test.tsx:141`、`src/components/PdfAnnotations.test.tsx:108` 同样如此。

被懒加载的 `MarkdownRenderer.tsx` 是全项目最重的模块之一，同步拉入：

```
src/components/MarkdownRenderer.tsx:1-19
  react-markdown / remark-gfm / remark-math / rehype-katex / rehype-raw /
  rehype-sanitize / katex/dist/katex.min.css / MarkdownRenderer.css
```

这些测试**没有 mock `MarkdownRenderer`**（三个测试文件均无 `vi.mock` 指向它），因此每个测试文件都要真实解析整条 markdown 依赖链。并发下 worker 抢占 CPU，1s 内无法完成动态 import + 渲染，`findByText` 超时。

配置侧无任何缓冲：`vite.config.ts` 与 `src/test/setup.ts` 均**未设置** `testTimeout` / `hookTimeout`，走 Vitest 默认 5000ms；而 `findByText` 的等待上限是 testing-library 的 1000ms，与 `testTimeout` 无关，无法被全局配置兜住。

### 影响

- **CI 会偶发红**：`ci-quick.yml` 与 `ci-full.yml` 都跑 `npm run test`（默认并发）。一旦红，开发者的第一反应是查代码，而非怀疑时序——浪费排查时间，且可能诱发「重跑一次就绿」的习惯。
- **削弱回归信号**：当「已知 flaky」被接受后，真实回归也会被归入同一类而被忽略。
- **S0 基线记录需修正**：S0 记录 `npm run test` 为「81 文件 / 993 测试全绿（两次运行结果一致）」。本次在**代码未改动**（`git status` 仅显示 8 个 untracked 的 review 文档，无 modified）的前提下复现失败，说明该结论依赖当时的机器负载，不具备跨环境稳定性。

### 修复方向（未实施）

优先级排序：

1. 给这 3 个用例的 `findByText` 显式提高超时（如 `{ timeout: 5000 }`），最小改动、直接消除症状。
2. 更彻底：在三个测试文件中 `vi.mock` 掉 `MarkdownRenderer`，用轻量 stub 替代。这同时消除 jsdom 重复解析 markdown 链的开销（见 S8-5）。
3. CI 增加 `--maxWorkers=1` 的兜底 job 或重跑策略 —— 治标，且会显著拉长 CI 时间，不建议作为主方案。

---

## 3. 已发现缺陷的测试覆盖缺口

这是本阶段最重要的交叉结论：**S0–S7 发现的 1 个 P0 + 5 个 P1，无一被现有测试覆盖。**

| 阶段 | 级别   | 问题                                         | 现有测试                                                                                                            | 缺口性质                                                                                                                                         |
| ---- | ------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| S4   | **P0** | `open_path` 命令注入链                       | `validate_open_url_accepts_http_and_https` / `validate_open_url_rejects_file_and_local_paths`（`lib.rs:2835,2841`） | **测试只验证 scheme 白名单，未覆盖 `open::that` 在 Windows 下 `cmd /c start` 的引号转义**。安全边界测试止步于自写的校验函数，真实危险函数零测试  |
| S3   | P1     | `tool_call.index` 无上限                     | `parse_sse_merges_parallel_tool_calls_by_index`（`llm_proxy.rs:1783`）                                              | 测试只覆盖 index=0/1 的**正常合并**，无超大 index（如 `index: 4294967295`）的边界用例                                                            |
| S2   | P1     | 词典下载失败残留 tmp 致永久 416              | 11 个测试覆盖校验/解压/Content-Range 解析                                                                           | `corrupt_dict_residue_is_removed_on_verification_failure`（`dictionary.rs:767`）测的是**校验失败**清理，不是**下载失败**残留；416 锁死路径零测试 |
| S2   | P1     | 恢复失败后回滚目录被无条件删除               | `checksum_mismatch_does_not_modify_current_data`（`backup.rs:600`）                                                 | 覆盖校验和不匹配的**前置**拦截，未覆盖「恢复中途失败 → 回滚目录被删」的数据丢失路径                                                              |
| S5   | P1     | AI Markdown 缺 `rehypeSanitizeSvgStyles`     | 见 S8-2 专述                                                                                                        | 存在**直接可测的断言缺口**                                                                                                                       |
| S7   | P1     | 滚动换页重建 `tabs` 击穿全部 `memo(PdfPage)` | 无 `React.memo` 引用稳定性测试                                                                                      | 性能回归无任何自动化守护                                                                                                                         |

**结构性观察**：安全/数据丢失类缺陷（S4 P0、S2×2 P1）集中在「校验函数之后的真实执行路径」。现有测试对**自写的纯函数校验逻辑**覆盖良好，对**调用系统 API 后的行为**（`open::that`、文件系统回滚、HTTP 续传状态机）覆盖薄弱。这是测试策略的系统性偏差，而非个别遗漏。

---

## 4. P2 · S8-2 · `rehypeSanitizeSvgStyles` 未接入 AI 渲染路径，且无测试可发现

### 证据

该安全插件**已实现且已导出**：

```
src/services/markdownSanitize.ts:175
  export function rehypeSanitizeSvgStyles() { ... }
```

**仅 `MarkdownViewer`（本地文档）接入了**：

```
src/components/MarkdownViewer.tsx:29-31   import { markdownSanitizeSchema, rehypeSanitizeSvgStyles }
src/components/MarkdownViewer.tsx:270-272 rehypePlugins={[rehypeRaw, rehypeSanitizeSvgStyles, [rehypeSanitize, markdownSanitizeSchema], rehypeKatex]}
```

**AI 回复路径（`MarkdownRenderer`）未接入**：

```
src/components/MarkdownRenderer.tsx:15    import { markdownSanitizeSchema }   ← 只导入 schema
src/components/MarkdownRenderer.tsx:176   rehypePlugins={[rehypeRaw, [rehypeSanitize, markdownSanitizeSchema]]}   ← SVG 分支
src/components/MarkdownRenderer.tsx:492   rehypePlugins={[rehypeRaw, citationPlugin, [rehypeSanitize, markdownSanitizeSchema], rehypeKatex]}   ← 主渲染
```

`grep -rn "rehypeSanitizeSvgStyles" src/` 全项目仅 3 处命中：定义处、`MarkdownViewer` 导入处、`MarkdownViewer` 使用处。**`MarkdownRenderer` 的两个 `rehypePlugins` 数组都不含它。**

由于 schema 在 `markdownSanitize.ts:75` 放开了 `"*": [..., "className", "style"]`，未经过 `rehypeSanitizeSvgStyles` 二次清洗的 `style` 属性会原样进入 DOM。这正是 S5 P1 的机制，本阶段从测试视角再次独立确认。

### 测试侧的缺口

`MarkdownRenderer.test.tsx` 有 9 处 SVG 相关断言，但全部是**渲染存在性**（`svg circle` / `rect` / `path` 在文档中、`pre` 不存在等），**无一条断言 `style` 属性被清洗**：

```
src/components/MarkdownRenderer.test.tsx:161-303
  断言均为 querySelector(...).toBeInTheDocument() / toBeNull()
  grep "style|sanitiz" → 仅 256 行 "copies the sanitized SVG rather than unsafe source markup"
```

而第 256 行那条测试的断言对象是 `onload` / `<script>` 被移除（schema 级拦截），**不是 style 清洗**（需插件级处理）。因此：

- 若为 `MarkdownRenderer` 补一条「`<svg style="position:fixed;z-index:9999">` 渲染后 style 被剥离」的测试，**当前必然失败**；
- 没有任何现有测试会因缺少该插件而变红。

同时 `markdownSanitize.ts` **自身无同名测试文件**（见 S8-3 清单），其中 `sanitizeSvgStyle` / `isSafeSvgStyleValue` 两个核心安全函数零单测。

---

## 5. P2 · S8-3 · 32 个源文件无同名测试，含多个安全/IO 关键模块

### 完整清单

**components（13）**：`ContextWidget.tsx`、`DocumentViewer.tsx`、`DocxViewer.tsx`、`ErrorBoundary.tsx`、`FlowAnnotationLayer.tsx`、`HibernatedPlaceholder.tsx`、`Icon.tsx`、`IconSelect.tsx`、`MemoryEditModal.tsx`、`PdfViewer.tsx`、`ThinkingIndicator.tsx`、`TitleBar.tsx`、`WordTooltip.tsx`

**hooks（5）**：`useClampedPopupPosition.ts`、`useDictionaryStatus.tsx`、`useModal.ts`、`usePdfDocument.ts`、`useWordLookup.ts`

**services（9）**：`dialog.ts`、`dictionary.ts`、`logs.ts`、**`markdownSanitize.ts`**、`pdfjs.ts`、`print.ts`、`printBoxRenderer.ts`、`recentFiles.ts`、`selection.ts`、`updater.ts`

**其他**：`documentViewerTypes.ts`、`i18n/index.ts`、`types/llm.ts`、`utils/citationLinks.ts`

### 需要区分的三类

S0 已修正过「按同名文件统计偏悲观」的口径，此处按风险重新分类：

**A 类 · 真实高风险缺口（应补）**

- `markdownSanitize.ts` —— 安全边界，含 `sanitizeSvgStyle` / `isSafeSvgStyleValue` 两个纯函数，是最容易测也最该测的一类。零测试。
- `ErrorBoundary.tsx` —— 全局崩溃兜底。`grep ErrorBoundary src/**/*.test.tsx` **零命中**。它捕获的是「渲染崩溃」，而崩溃场景恰恰无法在测试中自然发生，必须显式构造。同时 S7 记录「Markdown ErrorBoundary 永不恢复」，该行为无任何测试守护。
- `recentFiles.ts` —— 有 `useRecentFiles.test.ts` 覆盖 hook 层，但 service 层 IO（`load_recent_files` / `save_recent_files` / `check_files_exist`）无独立测试。
- `print.ts` / `printBoxRenderer.ts` —— 打印链路，涉及临时文件与二进制导出。`lib.rs` 侧 `write_print_temp_file_*` 有 3 个 Rust 测试，前端编排层无测试。

**B 类 · 有间接覆盖（可接受）**

- `PdfViewer.tsx` —— 无同名测试，但有 4 个专项测试：`PdfViewer.keyboard` / `pageJump` / `state` / `zoom`。
- `DocxViewer.tsx` / `DocumentViewer.tsx` / `FlowAnnotationLayer.tsx` —— `document-formats.spec.ts`（8 个 E2E 用例）覆盖。
- `usePdfDocument.ts` —— `PdfViewer.state.test.tsx` 间接覆盖。

**C 类 · 薄封装 / 类型定义（无需测试）**

- `Icon.tsx`、`IconSelect.tsx`、`ThinkingIndicator.tsx`、`TitleBar.tsx`、`HibernatedPlaceholder.tsx`、`ContextWidget.tsx`、`WordTooltip.tsx` —— 纯展示。
- `documentViewerTypes.ts`、`types/llm.ts`、`i18n/index.ts` —— 类型与配置。
- `useModal.ts`、`selection.ts`、`dialog.ts` —— 薄封装。

---

## 6. P2 · S8-4 · E2E mock 对未处理命令的兜底策略不一致

### 证据

同一项目内存在两种截然不同的兜底行为。

**严格（抛错）—— 2 个文件**：

```
e2e/app.spec.ts:12         throw new Error(`Unhandled Tauri invoke command: ${cmd}`);
e2e/whats-new.spec.ts:30   throw new Error(`Unhandled Tauri invoke command: ${cmd}`);
e2e/whats-new.spec.ts:80   throw new Error(`Unhandled Tauri invoke command: ${cmd}`);
```

**宽松（`console.warn` 后返回 `undefined`）—— 6 个文件**：

```
e2e/tauri-mock.ts:296              console.warn("Unhandled Tauri invoke command:", cmd, args); return undefined;
e2e/multi-tab-state.spec.ts:72     console.warn(...)
e2e/pdf-large-doc.spec.ts:86       console.warn(...)
e2e/pdf-page-jump.spec.ts:59       console.warn(...)
e2e/pdf-selection-translate.spec.ts:84  console.warn(...)
e2e/pdf-tab-budget.spec.ts:100     console.warn(...)
```

没有任何 spec 断言 `console.warn` 未被触发（`grep "Unhandled Tauri invoke\|console" e2e/*.spec.ts` 仅命中上述 mock 自身定义与 tab-budget 的性能日志）。

### 影响

被测 UI 若新增一条 IPC 调用而 mock 未同步，**测试仍会通过**，只是静默拿到 `undefined`。这会让 E2E 在「前端新增命令」时失去契约校验能力 —— 而 S1 确认 46 个 IPC 命令当前完全对齐，这个对齐状态没有任何自动化守护。

### mock 覆盖面缺口

`setupTauriMock` 覆盖 31 个命令；真实 Rust 命令 46 个。**未被任何 E2E mock 覆盖的 15 个**：

```
download_dictionary    export_data_backup    restore_data_backup
lookup_word            open_default_apps_settings    open_logs_dir
open_path              open_print_file        read_session_image
read_user_image        save_session_image     take_pending_open_pdfs
test_connection        web_tools_fetch        web_tools_search
```

其中 `open_path` 正是 S4 P0 的入口 —— **E2E 侧零覆盖**（`grep open_path e2e/` 零命中）。AI 工具链（`web_tools_*`、`read_pdf_bytes` 的工具侧调用）也完全依赖 mock 兜底。

---

## 7. P2 · S8-5 · 测试基础设施的三处失真

### 7.1 全局 Observer mock 使视口逻辑分支永久不可达

`src/test/setup.ts:74-96` 全局替换 `IntersectionObserver` 与 `ResizeObserver` 为**永不触发回调**的空实现：

```
src/test/setup.ts:75-86   class IntersectionObserver { observe() {} unobserve() {} disconnect() {} }
src/test/setup.ts:89-95   class ResizeObserver { observe() {} unobserve() {} disconnect() {} }
```

而生产代码重度依赖它们：

```
IntersectionObserver: PdfPage.tsx:388（页面可见性）、useViewportManager.ts:53,77,367,385、useScrollPageSync.ts:27,59,124,165
ResizeObserver:      FlowAnnotationLayer.tsx:50、useClampedPopupPosition.ts:65、useRightPanelLayout.ts:72、
                     useScrollPageSync.ts:216、useZoomAnchor.ts:268
```

**测试侧验证**：

- `grep IntersectionObserver src/**/*.test.*` → **零命中**。无任何测试覆盖该 mock 或提供可控替代。
- `grep ResizeObserver src/**/*.test.*` → 仅 2 处，均为 `vi.stubGlobal` 提供可控实现：`InterpretPopup.test.tsx:84`、`TranslatePopup.test.tsx:231`。

这意味着 `PdfPage` 的可见性上报、`useViewportManager` 的 ratio 状态、`useScrollPageSync` 的 IO 剪枝分支、`useRightPanelLayout` / `useZoomAnchor` / `useClampedPopupPosition` 的 RO 回调，**在单测中全部走不到**。

S6 记录的多个问题（全桶批注重建、单页加载失败永久冻结、搜索重复全文扫描）都位于这条链路上；S7 的 P1（`memo(PdfPage)` 击穿）同样依赖可见性集合变化。这些缺陷无法被当前单测捕获。

现有的 `useScrollPageSync.test.tsx` 通过 stub `getBoundingClientRect` 几何（`makeEl`，第 12-27 行）走**纯计算路径**，绕开了 IO 回调；`useViewportManager.test.tsx` 通过直接 `act()` 调用 `setPageVisible`（第 191-206 行）**注入**可见性，同样绕过 IO。测试的是「拿到可见性之后怎么算」，而非「可见性怎么被观测到」。

### 7.2 全局 `crypto` mock 覆盖面过窄

`src/test/setup.ts:26-32` 用 `Object.defineProperty(globalThis, "crypto", { value: { randomUUID } })` **整体替换** `crypto`，只保留 `randomUUID`。

当前安全：`grep "crypto\.\(subtle\|getRandomValues\|randomUUID\)" src/` 在非测试代码中仅命中 `randomUUID`（`useImageAttachments.ts:87,106`、`usePersistence.ts:1654,1695`、`useTabs.ts:387`、`annotations.ts:166`、`llm.ts:58-59`、`stash.ts:42`、`sessions.ts:134,149`、`citations.ts:60`），无 `crypto.subtle` / `getRandomValues` 使用。

风险：未来一旦引入 `crypto.subtle`（如本地文件哈希、WebCrypto 校验），所有单测中该 API 会静默 `undefined`，测试以 `TypeError` 或静默失败收场，且错误信息指向测试而非根因。同时 `Object.defineProperty` 默认 `configurable: false`，单个测试无法用 `vi.stubGlobal` 覆盖。

`llm.ts:58` 已有 `typeof crypto !== "undefined" && crypto.randomUUID` 的防御性判断，说明代码作者已预期 crypto 可能缺失 —— 该分支本身也值得一条测试。

### 7.3 `localStorage` mock 缺 `clear` 隔离约定

`src/test/setup.ts:35-52` 的 `localStorage` mock 是**模块级单例**（`store` 闭包），`afterEach`（第 20-23 行）只重置 `uuidCounter` 与 `cleanup()`，**不调用 `localStorage.clear()`**。

因此 localStorage 状态在**同一测试文件内跨用例泄漏**。5 个使用 localStorage 的测试文件各自手动 `clear()`：

```
src/App.test.tsx:285                    localStorage.clear();
src/hooks/useRightPanelLayout.test.tsx:10  localStorage.clear();
src/services/sessions.test.ts:50         localStorage.clear();
src/services/settings.test.ts:36         localStorage.clear();
src/services/llm.test.ts:16              localStorage.clear();
```

当前无实际故障（这 5 个文件都做了清理），但约定靠人记忆维持。新增测试若写了 localStorage 而忘记 `clear()`，会产生依赖执行顺序的隐蔽失败 —— 而 Vitest 默认并发执行，顺序不保证。

生产代码中 localStorage 的使用点：`App.tsx:1509,1519`（并排引导标记）、`settings.ts:72,92,248,250,269,285,303`（旧版迁移）。

---

## 8. P2 · S8-6 · 覆盖率无门禁、CI 不跑覆盖率

### 证据

```
grep "thresholds|coverageThreshold|c8|nyc" vite.config.ts package.json   → 零命中
grep "coverage" .github/workflows/*.yml                                   → 零命中
```

`vite.config.ts` 的 `coverage` 配置仅指定 provider / reporter / include / exclude，**无 `thresholds`**。`ci-quick.yml`、`ci-full.yml`、`release.yml` 三者均只跑 `npm run test`（无 coverage）。

S0 实测覆盖率为 79.51% statements / 71.14% branches / 82.12% lines。但这个数字**只存在于本地手动运行**，没有任何机制阻止其下降。分支覆盖率 71.14% 意味着近三成分支从未执行 —— 结合 S8-3 的 32 个无测试文件与 S8-5.1 的 Observer 盲区，这个数字与实际风险分布是吻合的。

### 附带发现：格式门禁缺失（与 S1 记录一致）

`npm run format:check` 当前报 11 个文件不合规：

```
src-tauri/tauri.conf.json
src/components/PdfViewer.keyboard.test.tsx
docs/MEMORY_IMPLEMENTATION_REVIEW.md
docs/reviews/S0–S7（8 个，本次审计产出）
```

其中 `src-tauri/tauri.conf.json` 与 `PdfViewer.keyboard.test.tsx` 是**仓库既有文件**。CI 无 format gate（S1 已记录），所以这些漂移不会被拦截。

---

## 9. 已核实无问题项汇总

| 项                                    | 核实方式                                                    | 结果                                                                                                    |
| ------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Rust 测试全绿                         | `cargo test` 实测                                           | 167 passed / 0 failed                                                                                   |
| Rust 无 ignore 测试                   | `grep "#\[ignore\]" src-tauri/src/`                         | 零命中                                                                                                  |
| E2E 无 skip / fixme                   | `grep "\.skip(\|\.fixme(\|\.todo(" e2e/*.spec.ts`           | 零命中                                                                                                  |
| 单测无 skip / todo                    | `grep "\.skip(\|\.todo(\|xit(\|xdescribe(" src/**/*.test.*` | 零命中（10 处 `act(` 误匹配已排除）                                                                     |
| 无快照测试                            | `grep "toMatchSnapshot\|toMatchInlineSnapshot" src/`        | 零命中                                                                                                  |
| lint                                  | `npm run lint`                                              | 0 error / 1 warning                                                                                     |
| `mockTauriInvoke` 的 `vi.doMock` 用法 | 读 `useRecentFiles.test.ts:85-105`、`webTools.test.ts`      | **正确**：均先 `vi.resetModules()` 再 `mockTauriInvoke` 后 `await import()`，符合 `doMock` 不提升的语义 |
| `src/test/mocks/tauri.ts` 严格性      | 读源码                                                      | **正确**：未注册的命令 `Promise.reject` 而非静默 resolve（优于 E2E 侧做法）                             |
| `main.rs` 无测试                      | 读源码                                                      | 合理：仅 panic hook 包装，`run()` 在 `lib.rs`                                                           |
| 失败 3 用例非代码回归                 | `git status`                                                | 工作树无 modified 文件，仅 8 个 untracked review 文档                                                   |
| 单并发全量通过                        | `npx vitest run --maxWorkers=1`                             | 81 passed / 993 passed                                                                                  |

---

## 10. 与既有阶段的关联修正

| 原记录                                                            | 本阶段核实结果                                                                                                                                                               |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S0：「`npm run test` 81 文件 / 993 测试全绿（两次运行结果一致）」 | **需加限定**。当前环境默认并发稳定失败 3 个，单并发全绿。该结论依赖机器负载，不具备跨环境稳定性                                                                              |
| S0：coverage 运行「稳定漏跑 `useRightPanelLayout.test.tsx`」      | 本次 coverage 运行未复现该漏跑（81 文件全部执行），但出现 broker timeout 与 3 个失败。S0 当时归因于「环境倾向」是对的，但根因更可能是**同一类时序/负载问题**，而非该文件特有 |
| S5 P1：AI Markdown 缺 `rehypeSanitizeSvgStyles`                   | **确认成立并加强**。本阶段证明该缺口无法被任何现有测试发现，且 `markdownSanitize.ts` 自身零测试                                                                              |
| S6：视口/滚动相关问题                                             | **定位到测试盲区根因**。全局 IntersectionObserver mock 使 IO 回调链路在单测中完全不可达                                                                                      |

---

## 11. 修复优先级建议（未实施）

**立即（解除 CI 偶发红）**

1. S8-1：3 个用例的 `findByText` 提高超时，或 `vi.mock` 掉 `MarkdownRenderer`。建议后者，同时缓解 jsdom 开销。

**高（安全 / 数据丢失）**

2. S8-2 + S5 P1：为 `markdownSanitize.ts` 补单测（`sanitizeSvgStyle` / `isSafeSvgStyleValue` 纯函数），并为 `MarkdownRenderer` 补「SVG style 被剥离」断言 —— 该测试当前必然失败，可作为修复的验收标准。
3. S4 P0：为 `open_path` 补 Windows `cmd /c start` 引号转义的测试。需 `#[cfg(target_os = "windows")]` 门控，并接入 `ci-full.yml` 已有的 `rust-windows-check` job 之外的测试执行。

**中（测试体系结构性）**

4. S8-3 A 类：`ErrorBoundary`、`recentFiles`、`print` 补测试。
5. S8-4：统一 E2E mock 兜底为抛错（或提供 `allowUnhandled` 显式白名单）。
6. S8-5.1：为 `PdfPage` / `useViewportManager` / `useScrollPageSync` 提供可控 IO 替身，覆盖 IO 回调链路。
7. S8-6：CI 加 `test:coverage` + `thresholds`（建议先设当前值 79/71/82 防退，再逐步提升）；加 `format:check` gate。

---

## 12. 下一阶段

**S9 · 汇总与修复路线** —— 汇总 S0–S8 全部发现（1 个 P0、6 个 P1、若干 P2），按风险 × 成本排序给出分批修复路线与验收标准。

本阶段全部发现**均未修复**，按约定继续推进。
