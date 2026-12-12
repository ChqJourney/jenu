import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import MarkdownRenderer from "./MarkdownRenderer";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  save: vi.fn(),
  copyToClipboard: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: mocks.save }));
vi.mock("../utils/clipboard", () => ({
  copyToClipboard: mocks.copyToClipboard,
}));

describe("MarkdownRenderer", () => {
  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue(undefined);
    mocks.save.mockReset();
    mocks.copyToClipboard.mockReset().mockResolvedValue(undefined);
  });

  it("renders plain paragraphs", () => {
    render(<MarkdownRenderer content={`第一段\n\n第二段`} />);
    expect(screen.getByText("第一段")).toBeInTheDocument();
    expect(screen.getByText("第二段")).toBeInTheDocument();
  });

  it("strips overlay and positioning styles from raw HTML", () => {
    render(
      <MarkdownRenderer
        content={`<div style="position:fixed;inset:0;z-index:99999;background:#fff">overlay</div>`}
      />
    );

    expect(screen.getByText("overlay")).not.toHaveAttribute("style");
  });

  it("renders GFM tables in a horizontal scroll container", () => {
    const content = `| 项目 | 值 |
|------|-----|
| A | 1 |
| B | 2 |`;
    render(<MarkdownRenderer content={content} />);
    expect(screen.getByText("项目")).toBeInTheDocument();
    expect(screen.getByText("A")).toBeInTheDocument();
    expect(document.querySelector(".markdown-table-scroll table")).toHaveClass(
      "markdown-table"
    );
  });

  it("expands a table into a dialog and closes it", () => {
    render(
      <MarkdownRenderer content={"| 项目 | 值 |\n|------|-----|\n| A | 1 |"} />
    );
    fireEvent.click(screen.getByRole("button", { name: "展开表格" }));

    const dialog = screen.getByRole("dialog", { name: "表格详情" });
    expect(within(dialog).getByText("项目")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "关闭" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("preserves table expansion and scroll positions when citation props are recreated", () => {
    const content = "| 项目 | 值 |\n|------|-----|\n| 第 2 页 | 1 |";
    const initialCitationClick = vi.fn();
    const latestCitationClick = vi.fn();
    const { rerender } = render(
      <MarkdownRenderer
        content={content}
        citations={[]}
        onCitationClick={initialCitationClick}
      />
    );
    const scroll = document.querySelector<HTMLElement>(
      ".markdown-table-scroll"
    );
    expect(scroll).not.toBeNull();
    scroll!.scrollLeft = 80;
    fireEvent.click(screen.getByRole("button", { name: "展开表格" }));
    const dialogScroll = document.querySelector<HTMLElement>(
      ".markdown-table-dialog-scroll"
    );
    expect(dialogScroll).not.toBeNull();
    dialogScroll!.scrollLeft = 60;

    rerender(
      <MarkdownRenderer
        content={content}
        citations={[]}
        onCitationClick={latestCitationClick}
      />
    );

    expect(
      screen.getByRole("dialog", { name: "表格详情" })
    ).toBeInTheDocument();
    expect(document.querySelector(".markdown-table-scroll")).toBe(scroll);
    expect(scroll!.scrollLeft).toBe(80);
    expect(document.querySelector(".markdown-table-dialog-scroll")).toBe(
      dialogScroll
    );
    expect(dialogScroll!.scrollLeft).toBe(60);
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "表格详情" })).getByRole(
        "link",
        { name: "第 2 页" }
      )
    );
    expect(latestCitationClick).toHaveBeenCalledWith(
      expect.objectContaining({ page: 2 })
    );
    expect(initialCitationClick).not.toHaveBeenCalled();
  });

  it("renders inline code and fenced code blocks", () => {
    const content = `使用 \`npm install\` 安装。\n\n\`\`\`\ncode line\n\`\`\``;
    render(<MarkdownRenderer content={content} />);
    expect(screen.getByText("npm install")).toBeInTheDocument();
    const pre = document.querySelector(".markdown-content pre");
    expect(pre).toBeInTheDocument();
    expect(pre?.textContent).toContain("code line");
  });

  it("renders task lists", () => {
    render(<MarkdownRenderer content={`- [x] 完成\n- [ ] 未完成`} />);
    expect(screen.getByText("完成")).toBeInTheDocument();
    expect(screen.getByText("未完成")).toBeInTheDocument();
  });

  it("renders KaTeX inline math", () => {
    render(<MarkdownRenderer content="能量公式 $E = mc^2$" />);
    const container = document.querySelector(".markdown-content");
    expect(container?.querySelector(".katex")).toBeInTheDocument();
  });

  it("renders KaTeX block math", () => {
    render(<MarkdownRenderer content="$$\\int_a^b f(x) dx$$" />);
    const container = document.querySelector(".markdown-content");
    expect(container?.querySelector(".katex")).toBeInTheDocument();
  });

  it("renders backslash-delimited inline and block math", () => {
    const content = String.raw`行内公式 \(E=mc^2\)

\[
\frac{a}{b}
\]`;
    render(<MarkdownRenderer content={content} />);
    const container = document.querySelector(".markdown-content");
    expect(container?.querySelectorAll(".katex")).toHaveLength(2);
    expect(container?.querySelector(".katex-display")).toBeInTheDocument();
    const annotations = Array.from(
      container?.querySelectorAll('annotation[encoding="application/x-tex"]') ??
        []
    );
    expect(annotations.map((node) => node.textContent)).toEqual([
      "E=mc^2",
      "\\frac{a}{b}",
    ]);
  });

  it("renders raw SVG in a preview card", () => {
    const content = `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="40" fill="red" />
    </svg>`;
    render(<MarkdownRenderer content={content} />);
    const card = document.querySelector(".markdown-svg-card");
    expect(card).toBeInTheDocument();
    expect(card?.querySelector("svg circle")).toBeInTheDocument();
  });

  it("preserves SVG text positioning attributes", () => {
    const content = `<svg viewBox="0 0 200 60" xmlns="http://www.w3.org/2000/svg">
      <text x="100" y="30" dx="4" dy="-2" rotate="5" text-anchor="middle" dominant-baseline="middle">Label<tspan dx="8" dy="3">A</tspan></text>
    </svg>`;
    render(<MarkdownRenderer content={content} />);
    const text = document.querySelector(".markdown-svg-stage text");
    expect(text).toHaveAttribute("dx", "4");
    expect(text).toHaveAttribute("dy", "-2");
    expect(text).toHaveAttribute("rotate", "5");
    expect(text).toHaveAttribute("text-anchor", "middle");
    expect(text).toHaveAttribute("dominant-baseline", "middle");
    expect(text?.querySelector("tspan")).toHaveAttribute("dx", "8");
    expect(text?.querySelector("tspan")).toHaveAttribute("dy", "3");
  });

  it("strips unsafe styles in SVG source previews while preserving presentation", () => {
    const content = `\`\`\`svg
<svg style="position:fixed;z-index:9999;fill:red"><rect width="10" height="10" /></svg>
\`\`\``;
    render(<MarkdownRenderer content={content} />);

    const svg = document.querySelector(".markdown-svg-stage svg");
    expect(svg?.getAttribute("style")).toContain("fill");
    expect(svg?.getAttribute("style")).not.toContain("position");
    expect(svg?.getAttribute("style")).not.toContain("z-index");
  });

  it("renders a closed SVG fence as a preview", () => {
    const content = `\`\`\`svg
<svg viewBox="0 0 100 100"><rect width="100" height="100" /></svg>
\`\`\``;
    render(<MarkdownRenderer content={content} />);
    expect(
      document.querySelector(".markdown-svg-card .markdown-svg-stage rect")
    ).toBeInTheDocument();
  });

  it.each([
    {
      name: "fenced",
      wrap: (source: string) => `\`\`\`svg\n${source}\n\`\`\``,
    },
    { name: "raw", wrap: (source: string) => source },
  ])(
    "preserves $name SVG markup across blank lines and four-space indentation",
    ({ wrap }) => {
      const source = `<?xml version="1.0" encoding="UTF-8"?>
<svg viewBox="0 0 100 100">
    <g>

    <circle cx="20" cy="20" r="10" />
    </g>

    <rect x="40" y="40" width="20" height="20" />
</svg>`;
      render(<MarkdownRenderer content={wrap(source)} />);
      const svg = document.querySelector(".markdown-svg-stage svg");
      expect(svg).toBeInTheDocument();
      expect(svg?.querySelector("g circle")).toBeInTheDocument();
      expect(svg?.querySelector("rect")).toBeInTheDocument();
      expect(document.querySelector(".markdown-svg-stage pre")).toBeNull();
    }
  );

  it("keeps an incomplete streaming SVG fence in source mode until closed", async () => {
    const incomplete = `\`\`\`svg
<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" /></svg>`;
    const { rerender } = render(<MarkdownRenderer content={incomplete} />);

    expect(screen.getByRole("button", { name: "预览" })).toBeDisabled();
    expect(document.querySelector(".markdown-svg-source")).toHaveTextContent(
      "<circle"
    );
    expect(document.querySelector(".markdown-svg-stage")).toBeNull();

    rerender(<MarkdownRenderer content={`${incomplete}\n\`\`\``} />);
    await waitFor(() =>
      expect(
        document.querySelector(".markdown-svg-card .markdown-svg-stage circle")
      ).toBeInTheDocument()
    );
  });

  it("switches a raw SVG between preview and source", () => {
    render(
      <MarkdownRenderer content='<svg viewBox="0 0 10 10"><path d="M0 0L10 10" /></svg>' />
    );
    fireEvent.click(screen.getByRole("button", { name: "源代码" }));
    expect(document.querySelector(".markdown-svg-source")).toHaveTextContent(
      "<svg"
    );

    fireEvent.click(screen.getByRole("button", { name: "预览" }));
    expect(
      document.querySelector(".markdown-svg-stage path")
    ).toBeInTheDocument();
  });

  it("copies the sanitized SVG rather than unsafe source markup", async () => {
    render(
      <MarkdownRenderer content='<svg onload="alert(1)"><script>alert(1)</script><circle cx="5" cy="5" r="4" /></svg>' />
    );
    fireEvent.click(screen.getByRole("button", { name: "复制 SVG" }));

    await waitFor(() => expect(mocks.copyToClipboard).toHaveBeenCalledOnce());
    const copied = mocks.copyToClipboard.mock.calls[0][0] as string;
    expect(copied).toContain("<circle");
    expect(copied).not.toContain("script");
    expect(copied).not.toContain("onload");
  });

  it("exports SVG through the system save dialog", async () => {
    mocks.save.mockResolvedValue("/tmp/diagram.svg");
    render(
      <MarkdownRenderer content={'```svg\n<svg><circle r="4" /></svg>\n```'} />
    );
    fireEvent.click(screen.getByRole("button", { name: "下载 SVG" }));

    await waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith("export_text_file", {
        filePath: "/tmp/diagram.svg",
        content: expect.stringContaining("<circle"),
      })
    );
  });

  it("expands an SVG into a dialog", () => {
    render(<MarkdownRenderer content='<svg><circle r="4" /></svg>' />);
    fireEvent.click(screen.getByRole("button", { name: "放大 SVG" }));
    expect(screen.getByRole("dialog", { name: "SVG 图" })).toBeInTheDocument();
    expect(
      document.querySelectorAll(
        ".markdown-svg-stage svg, .markdown-svg-dialog-stage svg"
      )
    ).toHaveLength(2);
  });

  it("keeps expanded SVG scroll events out of the chat scroll container", () => {
    const onScroll = vi.fn();
    render(
      <div onScroll={onScroll}>
        <MarkdownRenderer content='<svg><circle r="4" /></svg>' />
      </div>
    );
    fireEvent.click(screen.getByRole("button", { name: "放大 SVG" }));
    const stage = document.querySelector(".markdown-svg-dialog-stage")!;

    fireEvent.scroll(stage);

    expect(onScroll).not.toHaveBeenCalled();
  });

  it("opens links in a new tab", () => {
    render(<MarkdownRenderer content="[链接](https://example.com)" />);
    const link = screen.getByRole("link", { name: "链接" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });
});
