import { renderAsync } from "docx-preview";
import type {
  DocumentBlock,
  DocumentModel,
  DocumentOutlineItem,
} from "./documents";

export interface ParsedDocxDocument {
  model: DocumentModel;
  content: HTMLElement;
  styles: HTMLElement;
}

const BLOCKED_ELEMENTS =
  "script,iframe,object,embed,link,meta,base,form,input,button";

export function sanitizeDocxDom(root: HTMLElement): void {
  root
    .querySelectorAll(BLOCKED_ELEMENTS)
    .forEach((element) => element.remove());
  root.querySelectorAll<HTMLElement>("*").forEach((element) => {
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim();
      if (name.startsWith("on")) element.removeAttribute(attribute.name);
      if (
        (name === "href" || name === "src" || name === "xlink:href") &&
        /^(?:javascript|vbscript|file):/i.test(value)
      ) {
        element.removeAttribute(attribute.name);
      }
      if (name === "src" && /^(?:https?:)?\/\//i.test(value)) {
        element.removeAttribute(attribute.name);
      }
    }
    if (element.style.position === "fixed") element.style.position = "static";
    element.style.removeProperty("behavior");
    element.style.removeProperty("-moz-binding");
  });
}

function normalizedText(element: Element): string {
  if (element.tagName === "TABLE") {
    return Array.from(element.querySelectorAll("tr"))
      .map((row) =>
        Array.from(row.querySelectorAll("th,td"))
          .map((cell) => (cell.textContent ?? "").replace(/\s+/g, " ").trim())
          .join(" | ")
      )
      .join("\n")
      .trim();
  }
  return (element.textContent ?? "").replace(/\s+/g, " ").trim();
}

function headingLevel(element: Element): number | undefined {
  const tag = element.tagName.match(/^H([1-6])$/);
  if (tag) return Number(tag[1]);
  const className = (element.getAttribute("class") ?? "").replace(/[_-]/g, " ");
  const match = className.match(/heading\s*([1-6])\b/i);
  return match ? Number(match[1]) : undefined;
}

export function sanitizeDocxStyles(root: HTMLElement): void {
  root.querySelectorAll("style").forEach((style) => {
    style.textContent = (style.textContent ?? "")
      .replace(/@import[^;]+;?/gi, "")
      .replace(/url\(\s*["']?(?:https?:)?\/\/[^)]*\)/gi, "none");
  });
}

export function buildDocxModel(root: HTMLElement): DocumentModel {
  const blocks: DocumentBlock[] = [];
  const outline: DocumentOutlineItem[] = [];
  let section = "";
  const candidates = Array.from(
    root.querySelectorAll("p,h1,h2,h3,h4,h5,h6,table")
  );
  for (const element of candidates) {
    if (element.tagName !== "TABLE" && element.closest("table")) continue;
    if (
      element.closest("table") &&
      element.tagName === "TABLE" &&
      element.parentElement?.closest("table")
    ) {
      continue;
    }
    const text = normalizedText(element);
    if (!text) continue;
    const index = blocks.length;
    const id = `docx-${index}`;
    const level = headingLevel(element);
    if (level) {
      section = text;
      outline.push({ id, title: text, level, blockIndex: index });
    }
    element.setAttribute("data-block-id", id);
    element.setAttribute("data-block-index", String(index));
    if (section) element.setAttribute("data-section", section);
    blocks.push({
      id,
      index,
      kind:
        element.tagName === "TABLE" ? "table" : level ? "heading" : "paragraph",
      text,
      section: section || undefined,
      level,
    });
  }
  return { format: "docx", blocks, outline };
}

export async function parseDocxDocument(
  bytes: Uint8Array
): Promise<ParsedDocxDocument> {
  const content = document.createElement("div");
  const styles = document.createElement("div");
  await renderAsync(bytes, content, styles, {
    inWrapper: false,
    ignoreWidth: false,
    ignoreHeight: true,
    ignoreFonts: false,
    breakPages: false,
    experimental: true,
    renderHeaders: true,
    renderFooters: true,
    renderFootnotes: true,
    renderEndnotes: true,
    renderChanges: false,
    renderComments: false,
    useBase64URL: true,
  });
  sanitizeDocxDom(content);
  sanitizeDocxStyles(styles);
  const model = buildDocxModel(content);
  return { model, content, styles };
}
