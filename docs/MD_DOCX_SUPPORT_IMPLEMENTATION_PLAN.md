# Markdown / DOCX 支持实施计划

> 日期：2026-12-02  
> 状态：已完成  
> 目标：在不重写 PDF 阅读器的前提下，支持 Markdown（`.md` / `.markdown`）与 DOCX（`.docx`）的本地阅读、选区 AI 操作、批注与会话持久化、已验证引用及 Agent Tools。

## 1. 实施原则

1. **统一文档语义，不统一版面实现**：通用层只处理文件、位置、选区、阅读状态和证据；PDF 页坐标、Flow 块位置分别由适配器处理。
2. **PDF 主链路低风险迁移**：保留 `PdfViewer` 内部实现，通过适配器接入通用 `DocumentViewerHost`，每阶段都运行 PDF 回归测试。
3. **垂直闭环优先**：先完成 Markdown 从打开到引用跳转的完整链路，再复用 Flow 能力实现 DOCX。
4. **持久化兼容**：旧 PDF 批注、暂存、会话和证据在加载时迁移；内存中只使用新位置模型。
5. **不伪造页码**：Markdown / DOCX 使用章节与块位置；PDF 专属页码、滑轨、打印、链接预览和截图不进入通用层。
6. **本地文档按不可信内容处理**：禁止脚本、危险 URL、任意本地资源读取和远程图片；DOCX 需要损坏文件与解压资源限制。

## 2. 目标架构

```text
App / useTabs / usePersistence / AiChatPanel
                  │
        通用 DocumentLocation / ViewState
                  │
          DocumentViewerHost
          ├── PdfViewerAdapter → 现有 PdfViewer
          ├── MarkdownViewer ─┐
          └── DocxViewer ─────┴→ Flow 选区 / 搜索 / 目录 / 批注定位
                  │
          DocumentTools / ToolSession
          ├── PdfTextProvider
          ├── MarkdownTextProvider
          └── DocxTextProvider
```

依赖约束：

- 通用文档模块不得依赖 `pdfjs-dist` 或 `PdfViewer`。
- Markdown / DOCX 不依赖 PDF 适配器。
- PDF 专属导航、引用解析和打印逻辑保留在 PDF 模块。
- 不引入通用插件系统；三种格式通过简单工厂分发。

## 3. 核心数据模型

### 3.1 文档与位置

```ts
type DocumentFormat = "pdf" | "markdown" | "docx";

type DocumentLocation =
  | {
      kind: "pdf";
      page: number;
      pdfX: number;
      pdfY: number;
      width?: number;
      height?: number;
    }
  | {
      kind: "flow";
      start: FlowTextPoint;
      end: FlowTextPoint;
      section?: string;
    };

interface FlowTextPoint {
  blockId: string;
  blockIndex: number;
  offset: number;
}
```

- `blockId`：同一文件重新解析后保持稳定。
- `blockIndex`：用于文档顺序排序。
- `offset`：块内规范化文本偏移。
- `start/end`：支持跨段落、跨表格选择。

### 3.2 选区与阅读状态

- `SelectionState` 分为 `viewport`（工具条屏幕位置）与 `location`（持久化原文位置）。
- `DocumentViewState` 分为 PDF 的 `pageNum/scale/scrollTop` 与 Flow 的 `fontScale/scrollTop/currentBlockId`。
- Tab 的待跳转目标统一为 `pendingLocation`。
- `StashSource`、`SourceEvidence` 和 `Annotation.anchor` 使用 `DocumentLocation`；来源同时记录 `DocumentFormat`。

### 3.3 旧数据迁移

- 旧 `page/pdfX/pdfY` 转为 `PdfLocation`。
- 旧 `Annotation.position` 转为 PDF anchor，并保留为 PDF 弹层展示数据。
- Rust 与 TypeScript 同步增加可选字段和默认值，覆盖旧 JSON 读取与新 JSON 写回测试。

## 4. 分阶段任务

### 阶段 0：文档核心与通用打开链路

- [x] 新建文档格式、位置、显示和迁移工具。
- [x] `PdfTab` 泛化为 `DocumentTab`，阅读状态按格式存储。
- [x] 新增 `DocumentViewerHost` 与 `PdfViewerAdapter`，App 不再直接决定 PDF 跳转细节。
- [x] 文件对话框、拖放、最近文件、单实例事件支持多种格式。
- [x] 后端泛化授权、读取、hash 和文件大小命令，保留 PDF 命令兼容包装。
- [x] 通用字节缓存与按格式休眠成本估算。

**完成门禁**：功能上仍只有 PDF 可见变化；现有 type-check、单测与 PDF E2E 通过。

### 阶段 1：Markdown 与 Flow 阅读闭环

- [x] Markdown mdast 块模型、标题目录与规范化文本索引。
- [x] `MarkdownViewer` 懒加载渲染，复用 GFM / math / KaTeX 依赖，使用文档专用 sanitize。
- [x] Flow 原生 Selection / Range 选区、跨块定位、搜索、目录和块跳转。
- [x] Flow 批注标记与翻译 / 解读 / 批注浮层接入。
- [x] Markdown 相对图片经后端受控读取；外部链接走 `open_path`，内部锚点阅读器内跳转。
- [x] 暂存、会话、分享、最近文件和重载恢复使用章节 / 块位置。

**完成门禁**：Markdown 打开 → 选区解读 / 翻译 → 暂存 → 会话 → 引用跳回 → 重启恢复全流程通过。

### 阶段 2：通用文档工具与位置化引用

- [x] PDF 工具注册表泛化为当前打开文档注册表。
- [x] `list_open_documents` / `read_document` / `search_in_document`。
- [x] PDF 保留页读取、页搜索与 `screenshot_pdf_page`。
- [x] Markdown 工具复用 Markdown 块模型，证据携带 Flow 位置。
- [x] `CitationNavigation` 支持 `DocumentLocation`，按目标格式分发导航。
- [x] Prompt、会话列表、排序、分享和 system addendum 使用统一位置显示；PDF 普通页码引用仍走 PDF 专属解析。

**完成门禁**：PDF / Markdown 混合自定义解读可分别生成已验证引用并跳回正确位置。

### 阶段 3：DOCX

- [x] 新增并懒加载 `docx-preview`，渲染到 detached DOM 后安全清理。
- [x] 从解析结果生成标题、段落、列表、表格等块模型，写入稳定 `data-block-id`。
- [x] 复用 Flow 选区、搜索、目录、批注和 Agent Tools。
- [x] 支持自动编号、合并单元格、图片、脚注 / 尾注基本展示。
- [x] 加密、损坏和超限文档提供明确错误；限制 ZIP 解压资源。
- [x] 不支持编辑、宏、OLE、完整修订管理和 Word 一致分页；不接入 PDF 打印链。

**完成门禁**：DOCX 与 Markdown 具有相同的阅读和 AI 闭环，复杂表格选区及引用定位正确。

### 阶段 4：测试、性能与文档收尾

- [x] 位置迁移、Flow Range、Markdown / DOCX 解析和工具单测。
- [x] 后端格式授权、资源目录穿越与 DOCX 限制测试。
- [x] Markdown / DOCX E2E：打开、搜索、选区 AI、持久化、引用、分屏、休眠。
- [x] PDF 全量回归；混合 PDF / Markdown / DOCX 会话回归。
- [x] 按格式测量并校准休眠成本，DOCX / Markdown 依赖独立懒加载 chunk。
- [x] 更新 `AGENTS.md`、README / 测试说明及 i18n 中英文案。

## 5. 测试与验收命令

```bash
npm run type-check
npm run lint
npm run test
npm run test:e2e
cd src-tauri && cargo test
```

关键验收场景：

1. PDF 既有页码、缩放、选区、打印、引用与多 Tab 行为不回归。
2. Markdown 标题、表格、公式、本地图片正确显示；危险 HTML 和远程资源不执行。
3. DOCX 标题、自动编号、表格、图片可读；损坏或加密文件不静默降级为空文档。
4. 三种格式的选区翻译 / 解读 / 批注 / 暂存及会话均按文件 hash 持久化。
5. 混合格式自定义解读和 Agent 工具证据均能精确跳回 PDF 页内位置或 Flow 原文块。
6. 所有新格式均支持分屏、keep-alive、休眠唤醒和最近文件恢复。

## 6. 非首版范围

- Markdown / DOCX 编辑。
- DOCX 修订管理、Word 批注编辑、宏、OLE、ActiveX。
- 与 Word 完全一致的 DOCX 分页和打印。
- Flow 文档普通文本中的 Clause / Table / Figure 未验证导航（首版只保证程序证据引用）。
- 扫描 PDF OCR 及其他新格式。
