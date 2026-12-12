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

<svg class="inline-diagram" onload="window.__inlineSvgExecuted = true">
  <circle cx="5" cy="5" r="4" />
  <text id="positioned-label" x="50" y="20" dx="4" dy="-2" rotate="5" text-anchor="middle" dominant-baseline="middle" style="text-anchor:end;dominant-baseline:middle;position:fixed;inset:0;fill:url(https://example.com/paint);stroke:url(#paint)">
    Label<tspan id="positioned-tspan" dx="8" dy="3">A</tspan>
  </text>
</svg>`);

    await screen.findByText("Injected");
    expect(container.querySelector(".injected-cover")).not.toHaveAttribute(
      "style"
    );
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("svg")).not.toHaveAttribute("onload");
    expect(container.querySelector("svg circle")).toBeInTheDocument();
    const label = container.querySelector("svg text");
    expect(label).toHaveAttribute("dx", "4");
    expect(label).toHaveAttribute("dy", "-2");
    expect(label).toHaveAttribute("rotate", "5");
    expect(label).toHaveAttribute("text-anchor", "middle");
    expect(label).toHaveAttribute("dominant-baseline", "middle");
    expect(label?.getAttribute("style")).toMatch(/text-anchor:\s*end/);
    expect(label?.getAttribute("style")).toMatch(/dominant-baseline:\s*middle/);
    expect(label?.getAttribute("style")).toMatch(/stroke:\s*url\("#paint"\)/);
    expect(label?.getAttribute("style")).not.toContain("position");
    expect(label?.getAttribute("style")).not.toContain("inset");
    expect(label?.getAttribute("style")).not.toContain("https://");
    expect(container.querySelector("svg tspan")).toHaveAttribute("dx", "8");
    expect(container.querySelector("svg tspan")).toHaveAttribute("dy", "3");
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
