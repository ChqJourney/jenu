import { describe, expect, it } from "vitest";
import {
  decodeMarkdownBytes,
  markdownBlockId,
  parseMarkdownDocument,
} from "./markdownDocument";

describe("markdownDocument", () => {
  it("builds stable blocks and a heading outline", () => {
    const source =
      "# Scope\n\nFirst paragraph.\n\n## Tests\n\n- item one\n- item two\n\n| A | B |\n| - | - |\n| 1 | 2 |\n";
    const first = parseMarkdownDocument(source);
    const second = parseMarkdownDocument(source);
    expect(first.outline.map((item) => item.title)).toEqual(["Scope", "Tests"]);
    expect(first.blocks.map((block) => block.kind)).toEqual([
      "heading",
      "paragraph",
      "heading",
      "listItem",
      "listItem",
      "table",
    ]);
    expect(first.blocks.map((block) => block.id)).toEqual(
      second.blocks.map((block) => block.id)
    );
    expect(first.blocks[first.blocks.length - 1]?.text).toContain("A");
    expect(first.blocks[first.blocks.length - 1]?.section).toBe("Tests");
  });

  it("extracts YAML front matter without adding it to the document blocks", () => {
    const source =
      "---\ntitle: 测试规范\nversion: 1.0\n---\n\n# Scope\n\nBody text.";
    const model = parseMarkdownDocument(source);
    expect(model.frontMatter).toBe("title: 测试规范\nversion: 1.0");
    expect(model.blocks.map((block) => block.text)).toEqual([
      "Scope",
      "Body text.",
    ]);
    expect(model.blocks[0].id).toBe(
      `md-${source.indexOf("# Scope")}-${source.indexOf("\n\nBody")}`
    );
    expect(model.blocks.some((block) => block.text.includes("version"))).toBe(
      false
    );
  });

  it("uses source offsets for renderer-compatible block ids", () => {
    expect(
      markdownBlockId({
        type: "paragraph",
        position: { start: { offset: 4 }, end: { offset: 20 } },
      })
    ).toBe("md-4-20");
  });

  it("decodes UTF-8 and rejects invalid input", () => {
    expect(decodeMarkdownBytes(new TextEncoder().encode("中文"))).toBe("中文");
    expect(() => decodeMarkdownBytes(new Uint8Array([0xff]))).toThrow();
  });
});
