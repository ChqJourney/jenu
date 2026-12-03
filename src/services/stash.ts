import {
  pdfLocation,
  type DocumentFormat,
  type DocumentLocation,
} from "./documents";

export interface StashSource {
  tabId: string;
  fileName: string;
  filePath: string;
  fileHash: string;
  format?: DocumentFormat;
  location?: DocumentLocation;
  /** @deprecated PDF 兼容字段，新代码请读取 location。 */
  page?: number;
  /** @deprecated PDF 兼容字段，新代码请读取 location。 */
  pdfX?: number;
  /** @deprecated PDF 兼容字段，新代码请读取 location。 */
  pdfY?: number;
}

export function getStashLocation(source: StashSource): DocumentLocation {
  return (
    source.location ??
    pdfLocation(source.page ?? 1, source.pdfX ?? 0, source.pdfY ?? 0)
  );
}

export function getStashFormat(source: StashSource): DocumentFormat {
  return source.format ?? "pdf";
}

export interface StashItem {
  id: string;
  source: StashSource;
  text: string;
  createdAt: number;
}

export function createStashItem(source: StashSource, text: string): StashItem {
  return {
    id: crypto.randomUUID(),
    source,
    text,
    createdAt: Date.now(),
  };
}

export function addStash(stashes: StashItem[], item: StashItem): StashItem[] {
  return [...stashes, item];
}

export function removeStash(stashes: StashItem[], id: string): StashItem[] {
  return stashes.filter((item) => item.id !== id);
}

export function updateStash(
  stashes: StashItem[],
  id: string,
  text: string
): StashItem[] {
  return stashes.map((item) => (item.id === id ? { ...item, text } : item));
}
