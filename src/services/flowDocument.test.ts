import { describe, expect, it } from "vitest";
import {
  flowLocationFromRange,
  rangeFromFlowLocation,
  searchFlowBlocks,
  selectFlowBlocksInRect,
} from "./flowDocument";
import type { DocumentBlock } from "./documents";

function makeContainer(): HTMLDivElement {
  const container = document.createElement("div");
  container.innerHTML = `
    <p data-block-id="b0" data-block-index="0" data-section="Scope">First <strong>paragraph</strong></p>
    <p data-block-id="b1" data-block-index="1" data-section="Scope">Second paragraph</p>
  `;
  document.body.appendChild(container);
  return container;
}

describe("flowDocument", () => {
  it("round-trips DOM text offsets", () => {
    const container = makeContainer();
    const firstText = container.querySelector("p")!.firstChild!;
    const strong = container.querySelector("strong")!.firstChild!;
    const range = document.createRange();
    range.setStart(firstText, 2);
    range.setEnd(strong, 3);
    const location = flowLocationFromRange(container, range)!;
    expect(location.start).toEqual({ blockId: "b0", blockIndex: 0, offset: 2 });
    expect(location.end.blockId).toBe("b0");
    expect(location.end.offset).toBe(9);

    const restored = rangeFromFlowLocation(container, location)!;
    expect(restored.toString()).toBe("rst par");
    container.remove();
  });

  it("searches all matches and returns flow evidence locations", () => {
    const blocks: DocumentBlock[] = [
      {
        id: "b0",
        index: 0,
        kind: "paragraph",
        text: "Clause one and clause two",
        section: "Scope",
      },
      { id: "b1", index: 1, kind: "paragraph", text: "Nothing here" },
    ];
    const matches = searchFlowBlocks(blocks, "clause");
    expect(matches).toHaveLength(2);
    expect(matches[0].location.start.blockId).toBe("b0");
    expect(matches[1].location.start.offset).toBe(15);
    expect(matches[0].location.section).toBe("Scope");
  });

  it("combines all intersecting blocks into one selection and overall bounds", () => {
    const container = makeContainer();
    const blocks = Array.from(
      container.querySelectorAll<HTMLElement>("[data-block-id]")
    );
    container.getBoundingClientRect = () => new DOMRect(0, 0, 300, 200);
    blocks[0].getBoundingClientRect = () => new DOMRect(10, 20, 200, 24);
    blocks[1].getBoundingClientRect = () => new DOMRect(10, 54, 180, 24);
    const model: DocumentBlock[] = [
      {
        id: "b0",
        index: 0,
        kind: "paragraph",
        text: "First paragraph",
        section: "Scope",
      },
      {
        id: "b1",
        index: 1,
        kind: "paragraph",
        text: "Second paragraph",
        section: "Scope",
      },
    ];

    const selection = selectFlowBlocksInRect(container, model, {
      x: 0,
      y: 10,
      width: 250,
      height: 80,
    });

    expect(selection?.text).toBe("First paragraph\nSecond paragraph");
    expect(selection?.location.start.blockId).toBe("b0");
    expect(selection?.location.end).toEqual({
      blockId: "b1",
      blockIndex: 1,
      offset: "Second paragraph".length,
    });
    expect(selection?.bounds).toEqual({ x: 10, y: 20, width: 200, height: 58 });
    container.remove();
  });
});
