import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import FlowDocumentFrame from "./FlowDocumentFrame";
import type { DocumentModel } from "../services/documents";
import { DEFAULT_SETTINGS } from "../services/settings";

const model: DocumentModel = {
  format: "markdown",
  blocks: [
    {
      id: "block-0",
      index: 0,
      kind: "paragraph",
      text: "Flow content",
    },
  ],
  outline: [],
};

function renderFrame(
  props: Partial<React.ComponentProps<typeof FlowDocumentFrame>> = {}
) {
  return render(
    <FlowDocumentFrame
      filePath="/test.md"
      tabId="tab-flow"
      format="markdown"
      model={model}
      settings={DEFAULT_SETTINGS}
      {...props}
    >
      <p data-block-id="block-0" data-block-index="0">
        Flow content
      </p>
    </FlowDocumentFrame>
  );
}

describe("FlowDocumentFrame", () => {
  it("ignores global search shortcuts while its keep-alive tab is inactive", () => {
    const { rerender } = renderFrame({ isActive: false });
    const frame = (
      <FlowDocumentFrame
        filePath="/test.md"
        tabId="tab-flow"
        format="markdown"
        model={model}
        settings={DEFAULT_SETTINGS}
        isActive
      >
        <p data-block-id="block-0" data-block-index="0">
          Flow content
        </p>
      </FlowDocumentFrame>
    );

    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    expect(screen.queryByLabelText("搜索文档内容")).not.toBeInTheDocument();

    rerender(frame);
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    expect(screen.getByLabelText("搜索文档内容")).toBeInTheDocument();
  });

  it("drags one rectangle and finishes with one PDF-compatible highlight", () => {
    const onSelection = vi.fn();
    renderFrame({ onSelection });
    const content = document.querySelector<HTMLElement>(
      ".flow-document-content"
    )!;
    const block = screen.getByText("Flow content");
    const container = document.querySelector<HTMLElement>(
      ".flow-scroll-container"
    )!;
    content.getBoundingClientRect = () => new DOMRect(0, 0, 200, 100);
    block.getBoundingClientRect = () => new DOMRect(10, 20, 100, 16);

    fireEvent.mouseDown(block, { button: 0, clientX: 5, clientY: 15 });
    fireEvent.mouseMove(container, { clientX: 120, clientY: 50 });
    const dragRect = document.querySelector(".flow-selection-rect");
    expect(dragRect).toHaveClass("document-selection-rect");

    fireEvent.mouseUp(container, { clientX: 120, clientY: 50 });

    expect(document.querySelectorAll(".flow-selection-rect")).toHaveLength(0);
    expect(document.querySelectorAll(".flow-text-highlight")).toHaveLength(1);
    expect(document.querySelector(".flow-text-highlight")).toHaveClass(
      "document-text-highlight"
    );
    expect(onSelection).toHaveBeenCalledWith(
      "tab-flow",
      expect.objectContaining({ text: "Flow content", format: "markdown" })
    );
  });

  it("restores a pending reading location without highlighting its block", async () => {
    HTMLElement.prototype.scrollTo = vi.fn();
    const onClearPendingLocation = vi.fn();
    renderFrame({
      initialState: {
        pendingLocation: {
          kind: "flow",
          start: { blockId: "block-0", blockIndex: 0, offset: 0 },
          end: { blockId: "block-0", blockIndex: 0, offset: 0 },
        },
        pendingLocationHighlight: false,
      },
      onClearPendingLocation,
    });

    await waitFor(() => expect(onClearPendingLocation).toHaveBeenCalled());
    expect(
      document.querySelector(".flow-block-active")
    ).not.toBeInTheDocument();
  });

  it("reports the new font scale instead of the previous render's value", async () => {
    const onStateChange = vi.fn();
    renderFrame({ onStateChange });

    fireEvent.click(screen.getByRole("button", { name: "放大" }));

    expect(screen.getByText("110%")).toBeInTheDocument();
    await waitFor(() => {
      expect(onStateChange).toHaveBeenCalledWith(
        expect.objectContaining({ fontScale: 1.1 }),
        "tab-flow"
      );
    });
  });
});
