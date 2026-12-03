import i18n from "i18next";

export type DocumentFormat = "pdf" | "markdown" | "docx";

export interface PdfLocation {
  kind: "pdf";
  page: number;
  pdfX: number;
  pdfY: number;
  width?: number;
  height?: number;
}

export interface FlowTextPoint {
  blockId: string;
  blockIndex: number;
  offset: number;
}

export interface FlowLocation {
  kind: "flow";
  start: FlowTextPoint;
  end: FlowTextPoint;
  section?: string;
}

export type DocumentLocation = PdfLocation | FlowLocation;

export interface DocumentOutlineItem {
  id: string;
  title: string;
  level: number;
  blockIndex: number;
}

export type DocumentBlockKind =
  "heading" | "paragraph" | "listItem" | "table" | "code" | "blockquote";

export interface DocumentBlock {
  id: string;
  index: number;
  kind: DocumentBlockKind;
  text: string;
  section?: string;
  level?: number;
}

export interface DocumentModel {
  format: Exclude<DocumentFormat, "pdf">;
  blocks: DocumentBlock[];
  outline: DocumentOutlineItem[];
}

export interface DocumentViewerState {
  pageNum?: number;
  scale?: number;
  scrollTop?: number;
  fontScale?: number;
  currentBlockId?: string;
  location?: DocumentLocation;
}

export function detectDocumentFormat(filePath: string): DocumentFormat | null {
  const extension = filePath.split(".").pop()?.toLowerCase();
  switch (extension) {
    case "pdf":
      return "pdf";
    case "md":
    case "markdown":
      return "markdown";
    case "docx":
      return "docx";
    default:
      return null;
  }
}

export function isSupportedDocumentPath(filePath: string): boolean {
  return detectDocumentFormat(filePath) !== null;
}

export function pdfLocation(
  page: number,
  pdfX = 0,
  pdfY = 0,
  width?: number,
  height?: number
): PdfLocation {
  return { kind: "pdf", page, pdfX, pdfY, width, height };
}

export function flowLocation(
  start: FlowTextPoint,
  end: FlowTextPoint = start,
  section?: string
): FlowLocation {
  return { kind: "flow", start, end, section };
}

export function blockLocation(
  block: Pick<DocumentBlock, "id" | "index" | "section">,
  offset = 0
): FlowLocation {
  const point = { blockId: block.id, blockIndex: block.index, offset };
  return flowLocation(point, point, block.section);
}

export function locationOrder(location: DocumentLocation): number {
  return location.kind === "pdf"
    ? location.page
    : location.start.blockIndex + 1;
}

export function formatDocumentLocation(location: DocumentLocation): string {
  if (location.kind === "pdf") {
    return i18n.t("document.pdfLocation", { page: location.page });
  }
  return (
    location.section?.trim() ||
    i18n.t("document.blockLocation", { index: location.start.blockIndex + 1 })
  );
}

export function isDocumentLocation(value: unknown): value is DocumentLocation {
  if (!value || typeof value !== "object") return false;
  const location = value as Partial<DocumentLocation>;
  if (location.kind === "pdf") {
    return (
      Number.isInteger(location.page) &&
      (location.page ?? 0) > 0 &&
      Number.isFinite(location.pdfX) &&
      Number.isFinite(location.pdfY)
    );
  }
  if (location.kind !== "flow") return false;
  const points = [location.start, location.end];
  return points.every(
    (point) =>
      point &&
      typeof point.blockId === "string" &&
      point.blockId.length > 0 &&
      Number.isInteger(point.blockIndex) &&
      point.blockIndex >= 0 &&
      Number.isInteger(point.offset) &&
      point.offset >= 0
  );
}
