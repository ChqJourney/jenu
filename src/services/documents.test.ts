import { describe, expect, it } from "vitest";
import {
  blockLocation,
  detectDocumentFormat,
  formatDocumentLocation,
  isDocumentLocation,
  locationOrder,
  pdfLocation,
} from "./documents";

describe("document formats and locations", () => {
  it("detects supported formats case-insensitively", () => {
    expect(detectDocumentFormat("/a/spec.PDF")).toBe("pdf");
    expect(detectDocumentFormat("/a/readme.md")).toBe("markdown");
    expect(detectDocumentFormat("/a/readme.markdown")).toBe("markdown");
    expect(detectDocumentFormat("/a/report.docx")).toBe("docx");
    expect(detectDocumentFormat("/a/report.doc")).toBeNull();
  });

  it("formats PDF and flow locations without inventing pages", () => {
    expect(formatDocumentLocation(pdfLocation(3))).toBe("PDF 第 3 页");
    const location = blockLocation({
      id: "b1",
      index: 17,
      section: "4.2 耐热",
    });
    expect(formatDocumentLocation(location)).toBe("4.2 耐热");
    expect(locationOrder(location)).toBe(18);
    expect(isDocumentLocation(location)).toBe(true);
  });

  it("rejects malformed persisted locations", () => {
    expect(isDocumentLocation({ kind: "pdf", page: 0, pdfX: 0, pdfY: 0 })).toBe(
      false
    );
    expect(
      isDocumentLocation({
        kind: "flow",
        start: { blockId: "", blockIndex: 0, offset: 0 },
        end: { blockId: "b", blockIndex: 0, offset: 0 },
      })
    ).toBe(false);
  });
});
