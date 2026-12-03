import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkFrontmatter from "remark-frontmatter";
import { toString } from "mdast-util-to-string";
import type {
  DocumentBlock,
  DocumentModel,
  DocumentOutlineItem,
} from "./documents";

interface MarkdownNode {
  type: string;
  depth?: number;
  value?: string;
  children?: MarkdownNode[];
  position?: {
    start?: { offset?: number };
    end?: { offset?: number };
  };
}

export function markdownBlockId(node: MarkdownNode, fallback = 0): string {
  const start = node.position?.start?.offset;
  const end = node.position?.end?.offset;
  return start !== undefined && end !== undefined
    ? `md-${start}-${end}`
    : `md-${fallback}`;
}

function normalizedText(node: MarkdownNode): string {
  return toString(node).replace(/\s+/g, " ").trim();
}

function blockKind(type: string): DocumentBlock["kind"] {
  switch (type) {
    case "heading":
      return "heading";
    case "listItem":
      return "listItem";
    case "table":
      return "table";
    case "code":
      return "code";
    case "blockquote":
      return "blockquote";
    default:
      return "paragraph";
  }
}

export interface MarkdownDocumentModel extends DocumentModel {
  format: "markdown";
  frontMatter?: string;
}

export function parseMarkdownDocument(source: string): MarkdownDocumentModel {
  const root = unified()
    .use(remarkParse)
    .use(remarkFrontmatter, "yaml")
    .use(remarkGfm)
    .use(remarkMath)
    .parse(source) as MarkdownNode;
  const blocks: DocumentBlock[] = [];
  const outline: DocumentOutlineItem[] = [];
  let section = "";

  const append = (node: MarkdownNode) => {
    const text = normalizedText(node);
    if (!text && node.type !== "code") return;
    const index = blocks.length;
    const id = markdownBlockId(node, index);
    const level = node.type === "heading" ? node.depth : undefined;
    if (node.type === "heading" && text) {
      section = text;
      outline.push({ id, title: text, level: level ?? 1, blockIndex: index });
    }
    blocks.push({
      id,
      index,
      kind: blockKind(node.type),
      text,
      section: section || undefined,
      level,
    });
  };

  for (const child of root.children ?? []) {
    if (child.type === "list") {
      for (const item of child.children ?? []) append(item);
    } else if (!["thematicBreak", "definition", "yaml"].includes(child.type)) {
      append(child);
    }
  }
  const frontMatter = root.children?.find(
    (child) => child.type === "yaml"
  )?.value;
  return { format: "markdown", blocks, outline, frontMatter };
}

export function decodeMarkdownBytes(bytes: Uint8Array): string {
  const content =
    bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes.buffer
      : bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength
        );
  return new TextDecoder("utf-8", { fatal: true }).decode(content);
}
