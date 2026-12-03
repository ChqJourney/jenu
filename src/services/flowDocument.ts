import type {
  DocumentBlock,
  DocumentLocation,
  FlowLocation,
  FlowTextPoint,
} from "./documents";

export interface FlowSearchMatch {
  id: string;
  blockId: string;
  blockIndex: number;
  location: FlowLocation;
  snippet: string;
}

function parentElement(node: Node): Element | null {
  return node instanceof Element ? node : node.parentElement;
}

export function flowBlockFromNode(
  node: Node,
  container: HTMLElement
): HTMLElement | null {
  const block = parentElement(node)?.closest<HTMLElement>("[data-block-id]");
  return block && container.contains(block) ? block : null;
}

export function flowPointFromDom(
  container: HTMLElement,
  node: Node,
  offset: number
): FlowTextPoint | null {
  const block = flowBlockFromNode(node, container);
  if (!block) return null;
  const range = document.createRange();
  range.selectNodeContents(block);
  range.setEnd(node, offset);
  return {
    blockId: block.dataset.blockId!,
    blockIndex: Number(block.dataset.blockIndex ?? 0),
    offset: range.toString().length,
  };
}

export function flowLocationFromRange(
  container: HTMLElement,
  range: Range
): FlowLocation | null {
  const start = flowPointFromDom(
    container,
    range.startContainer,
    range.startOffset
  );
  const end = flowPointFromDom(container, range.endContainer, range.endOffset);
  if (!start || !end) return null;
  const startBlock = flowBlockFromNode(range.startContainer, container);
  return {
    kind: "flow",
    start,
    end,
    section: startBlock?.dataset.section || undefined,
  };
}

export function findFlowBlock(
  container: HTMLElement,
  blockId: string
): HTMLElement | null {
  return (
    Array.from(container.querySelectorAll<HTMLElement>("[data-block-id]")).find(
      (element) => element.dataset.blockId === blockId
    ) ?? null
  );
}

function domPointAtOffset(
  block: HTMLElement,
  targetOffset: number
): { node: Node; offset: number } {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let remaining = Math.max(0, targetOffset);
  let last: Text | null = null;
  let current = walker.nextNode() as Text | null;
  while (current) {
    last = current;
    if (remaining <= current.data.length) {
      return { node: current, offset: remaining };
    }
    remaining -= current.data.length;
    current = walker.nextNode() as Text | null;
  }
  return { node: last ?? block, offset: last?.data.length ?? 0 };
}

export function rangeFromFlowLocation(
  container: HTMLElement,
  location: FlowLocation
): Range | null {
  const startBlock = findFlowBlock(container, location.start.blockId);
  const endBlock = findFlowBlock(container, location.end.blockId);
  if (!startBlock || !endBlock) return null;
  const start = domPointAtOffset(startBlock, location.start.offset);
  const end = domPointAtOffset(endBlock, location.end.offset);
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  return range;
}

export function scrollToFlowLocation(
  container: HTMLElement,
  location: DocumentLocation
): boolean {
  if (location.kind !== "flow") return false;
  const block = findFlowBlock(container, location.start.blockId);
  if (!block) return false;
  const containerRect = container.getBoundingClientRect();
  const blockRect = block.getBoundingClientRect();
  const targetTop =
    container.scrollTop + blockRect.top - containerRect.top - 72;
  const blockBottom = blockRect.bottom;
  const alreadyVisible =
    blockRect.top >= containerRect.top + 24 &&
    blockBottom <= containerRect.bottom - 24;
  if (!alreadyVisible) {
    container.scrollTo({ top: Math.max(0, targetTop), behavior: "auto" });
  }
  return true;
}

export function searchFlowBlocks(
  blocks: DocumentBlock[],
  query: string,
  maxResults = 200
): FlowSearchMatch[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return [];
  const matches: FlowSearchMatch[] = [];
  for (const block of blocks) {
    const text = block.text;
    const lower = text.toLocaleLowerCase();
    let from = 0;
    while (from < lower.length && matches.length < maxResults) {
      const index = lower.indexOf(normalized, from);
      if (index < 0) break;
      const point = {
        blockId: block.id,
        blockIndex: block.index,
        offset: index,
      };
      const end = { ...point, offset: index + normalized.length };
      const snippetStart = Math.max(0, index - 60);
      const snippetEnd = Math.min(text.length, end.offset + 60);
      matches.push({
        id: `${block.id}-${index}`,
        blockId: block.id,
        blockIndex: block.index,
        location: { kind: "flow", start: point, end, section: block.section },
        snippet: `${snippetStart > 0 ? "…" : ""}${text.slice(
          snippetStart,
          snippetEnd
        )}${snippetEnd < text.length ? "…" : ""}`,
      });
      from = end.offset;
    }
    if (matches.length >= maxResults) break;
  }
  return matches;
}
