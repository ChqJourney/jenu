import { describe, expect, it } from "vitest";
import {
  extractStandardIdentifiers,
  extractStandardRefs,
  normalizeStandardIdentifier,
  parseStandardIdentifier,
  standardScope,
} from "./standardIdentifiers";

describe("standardIdentifiers", () => {
  it("uses the longest publisher and preserves all part numbers", () => {
    expect(parseStandardIdentifier("en iec 60335-2-15:2020")).toEqual({
      publisher: "EN IEC",
      number: "60335-2-15",
      edition: "2020",
      familyKey: "EN IEC:60335-2-15",
    });
    expect(normalizeStandardIdentifier("gb／t 1234.1")).toBe("GB/T 1234.1");
  });

  it("separates editions from family keys and isolates EN IEC from IEC", () => {
    const current = extractStandardIdentifiers("IEC 60335-1:2020");
    const older = extractStandardIdentifiers("IEC 60335-1:2010");
    const same = extractStandardIdentifiers("IEC 60335-1:2020");
    expect(current[0].familyKey).toBe(older[0].familyKey);
    expect(standardScope(current, older).allowed).toBe(false);
    expect(standardScope(current, same)).toMatchObject({
      allowed: true,
      score: 1,
    });
    expect(
      standardScope(current, extractStandardIdentifiers("EN IEC 60335-1:2020"))
        .allowed
    ).toBe(false);
  });

  it("does not exclude candidates when either standard set is empty", () => {
    expect(standardScope([], []).allowed).toBe(true);
    expect(standardScope([], extractStandardIdentifiers("UL 1598")).score).toBe(
      0
    );
  });

  it("keeps a compatible pair in a multi-standard document", () => {
    const current = extractStandardIdentifiers("IEC 60335-1:2020 and UL 1598");
    const card = extractStandardIdentifiers(
      "IEC 60335-1:2020 and IEC 60335-2-15"
    );
    expect(standardScope(current, card)).toMatchObject({
      allowed: true,
      score: 1,
    });
  });

  it("extracts repeated identifiers once and rejects incomplete text", () => {
    expect(extractStandardRefs("IEC 60335-1:2020 / IEC 60335-1:2020")).toEqual([
      "IEC 60335-1:2020",
    ]);
    expect(parseStandardIdentifier("IEC standard")).toBeNull();
    expect(parseStandardIdentifier("60335-1")).toBeNull();
    expect(parseStandardIdentifier("IEC 60335-1:20")).toBeNull();
  });
});
