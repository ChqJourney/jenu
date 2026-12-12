import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";

const outDir = path.resolve("e2e/fixtures");
fs.mkdirSync(outDir, { recursive: true });

const markdown = `---
title: Markdown 安全规范
version: 1.0
tags:
  - safety
  - test
---

# Markdown 安全要求

本文用于验证 **Markdown 文档** 的标题、选区和引用。

## 适用范围

Markdown 专属条款：设备必须通过耐热测试。

## 测试参数

| 条款 | 要求 |
| --- | --- |
| 6.2.1 | 环境温度为 25 ℃ |
| 6.2.2 | 相对湿度不超过 75% |

公式：$E = mc^2$

![本地示意图](sample-doc-image.svg)

<svg class="inline-diagram" viewBox="0 0 120 40" width="120" height="40" onload="window.__inlineSvgExecuted = true">
  <rect x="0" y="0" width="120" height="40" fill="#e8f0f5" />
  <circle cx="20" cy="20" r="10" fill="#4d83aa" />
  <text x="100" y="20" text-anchor="middle" dominant-baseline="middle" style="alignment-baseline:middle">OK</text>
</svg>
`;
fs.writeFileSync(path.join(outDir, "sample.md"), markdown);
const anchorMarkdown = `# 同名标题\n\n${Array.from(
  { length: 20 },
  (_, index) =>
    `Paragraph ${String(index + 1).padStart(2, "0")}: enough content to make the document scrollable in split view.`
).join("\n\n")}\n\n[返回同名标题](#同名标题)\n`;
fs.writeFileSync(path.join(outDir, "sample-anchor.md"), anchorMarkdown);
fs.writeFileSync(
  path.join(outDir, "sample-doc-image.svg"),
  '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="40"><rect width="180" height="40" fill="#e8f0f5"/><text x="12" y="25">Local image</text></svg>'
);

const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
</Types>`;
const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;
const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style>
</w:styles>`;
const numbering = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
</w:numbering>`;
const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
  <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>DOCX 安全要求</w:t></w:r></w:p>
  <w:p><w:r><w:t>本文用于验证 DOCX 文档的标题、表格、选区和引用。</w:t></w:r></w:p>
  <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>测试条款</w:t></w:r></w:p>
  <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>DOCX 专属条款：设备必须通过耐热测试。</w:t></w:r></w:p>
  <w:tbl><w:tr><w:tc><w:p><w:r><w:t>条款</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>要求</w:t></w:r></w:p></w:tc></w:tr>
  <w:tr><w:tc><w:p><w:r><w:t>6.2.1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>环境温度为 25 ℃</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
  <w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>
</w:body></w:document>`;

const zip = new JSZip();
zip.file("[Content_Types].xml", contentTypes);
zip.file("_rels/.rels", rootRels);
zip.file("word/document.xml", documentXml);
zip.file("word/styles.xml", styles);
zip.file("word/numbering.xml", numbering);
fs.writeFileSync(
  path.join(outDir, "sample.docx"),
  await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" })
);
console.log(
  "Generated sample.md, sample-anchor.md, sample.docx and sample-doc-image.svg"
);
