import { describe, expect, it } from "vitest";
import { normalizeAiMarkdown } from "./aiMarkdown";

describe("normalizeAiMarkdown", () => {
  it("normalizes backslash math delimiters outside code", () => {
    const input = [
      "```text",
      String.raw`\(E=mc^2\)`,
      "```",
      "",
      "`" + String.raw`\(E=mc^2\)` + "`",
      "",
      String.raw`行内 \(E=mc^2\)`,
      "",
      String.raw`\[`,
      String.raw`\frac{a}{b}`,
      String.raw`\]`,
    ].join("\n");

    const normalized = normalizeAiMarkdown(input);

    expect(normalized).toContain("```text\n\\(E=mc^2\\)\n```");
    expect(normalized).toContain("`\\(E=mc^2\\)`");
    expect(normalized).toContain("行内 $E=mc^2$");
    expect(normalized).toContain("$$\n\\frac{a}{b}\n$$");
  });

  it("protects raw SVG without changing its contents", () => {
    const source = String.raw`<svg viewBox="0 0 100 100">
    <text>

    \(E=mc^2\)
    </text>
</svg>`;
    const normalized = normalizeAiMarkdown(source);

    expect(normalized).toContain("```svg\n");
    expect(normalized).toContain(source);
    expect(normalized).not.toContain("$E=mc^2$");
  });

  it("does not convert SVG inside inline code", () => {
    const input = "`<svg><text>\\(E=mc^2\\)</text></svg>`";
    expect(normalizeAiMarkdown(input)).toBe(input);
  });

  it("leaves unmatched and escaped delimiters unchanged", () => {
    const input = String.raw`未闭合 \(E=mc^2 与字面量 \\(x\\)`;
    expect(normalizeAiMarkdown(input)).toBe(input);
  });
});
