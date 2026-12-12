import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildDocxModel,
  parseDocxDocument,
  sanitizeDocxDom,
} from "./docxDocument";

const mocks = vi.hoisted(() => ({ renderAsync: vi.fn() }));
vi.mock("docx-preview", () => ({ renderAsync: mocks.renderAsync }));

describe("docxDocument", () => {
  beforeEach(() => {
    mocks.renderAsync.mockReset().mockResolvedValue(undefined);
  });

  it("loads embedded fonts and calculates Word tab stops", async () => {
    await parseDocxDocument(new Uint8Array([1, 2, 3]));
    expect(mocks.renderAsync).toHaveBeenCalledWith(
      new Uint8Array([1, 2, 3]),
      expect.any(HTMLDivElement),
      expect.any(HTMLDivElement),
      expect.objectContaining({ ignoreFonts: false, experimental: true })
    );
  });

  it("builds heading, paragraph and table blocks with stable ids", () => {
    const root = document.createElement("div");
    root.innerHTML = `
      <p class="Heading1">Safety requirements</p>
      <p>Applicable to equipment.</p>
      <table><tbody><tr><td>Clause</td><td>Requirement</td></tr></tbody></table>
    `;
    const model = buildDocxModel(root);
    expect(model.outline).toEqual([
      { id: "docx-0", title: "Safety requirements", level: 1, blockIndex: 0 },
    ]);
    expect(model.blocks).toHaveLength(3);
    expect(model.blocks[2]).toMatchObject({
      kind: "table",
      section: "Safety requirements",
    });
    expect(model.blocks[2].text).toContain("Clause | Requirement");
    expect(root.querySelector("table")?.getAttribute("data-block-id")).toBe(
      "docx-2"
    );
  });

  it("removes active content and unsafe resource URLs", () => {
    const root = document.createElement("div");
    root.innerHTML = `
      <script>alert(1)</script>
      <p onclick="alert(1)" style="position:fixed">Text</p>
      <a href="javascript:alert(1)">Bad</a>
      <img src="https://example.com/tracker.png" />
      <img src="data:image/png;base64,AA==" />
    `;
    sanitizeDocxDom(root);
    expect(root.querySelector("script")).toBeNull();
    const paragraph = root.querySelector("p")!;
    expect(paragraph.getAttribute("onclick")).toBeNull();
    expect(paragraph.style.position).toBe("static");
    expect(root.querySelector("a")?.getAttribute("href")).toBeNull();
    expect(root.querySelector("img")?.getAttribute("src")).toBeNull();
    expect(root.querySelectorAll("img")[1].getAttribute("src")).toContain(
      "data:"
    );
  });
});
