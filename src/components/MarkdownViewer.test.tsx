import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import MarkdownViewer from "./MarkdownViewer";
import { DEFAULT_SETTINGS } from "../services/settings";

function renderViewer(source: string) {
  return render(
    <MarkdownViewer
      filePath="/test.md"
      cachedBytes={new TextEncoder().encode(source)}
      settings={DEFAULT_SETTINGS}
    />
  );
}

describe("MarkdownViewer", () => {
  it("removes active content and arbitrary inline styles from local documents", async () => {
    const { container } = renderViewer(`# Safety

<div class="injected-cover" style="position:fixed;inset:0;z-index:99999">Injected</div>

<script>window.__markdownScriptExecuted = true</script>

<svg class="inline-diagram" onload="window.__inlineSvgExecuted = true"><circle cx="5" cy="5" r="4" /></svg>`);

    await screen.findByText("Injected");
    expect(container.querySelector(".injected-cover")).not.toHaveAttribute(
      "style"
    );
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("svg")).not.toHaveAttribute("onload");
    expect(container.querySelector("svg circle")).toBeInTheDocument();
  });

  it("resolves internal anchors only inside the clicked viewer", async () => {
    const source = "# Shared\n\n[Jump](#shared)";
    render(
      <>
        <MarkdownViewer
          filePath="/first.md"
          cachedBytes={new TextEncoder().encode(source)}
          settings={DEFAULT_SETTINGS}
        />
        <MarkdownViewer
          filePath="/second.md"
          cachedBytes={new TextEncoder().encode(source)}
          settings={DEFAULT_SETTINGS}
        />
      </>
    );

    const headings = await screen.findAllByText("Shared");
    const firstScroll = vi.fn();
    const secondScroll = vi.fn();
    headings[0].scrollIntoView = firstScroll;
    headings[1].scrollIntoView = secondScroll;

    fireEvent.click(screen.getAllByRole("link", { name: "Jump" })[1]);

    expect(secondScroll).toHaveBeenCalledWith({ block: "start" });
    expect(firstScroll).not.toHaveBeenCalled();
  });
});
