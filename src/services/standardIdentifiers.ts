export interface StandardIdentity {
  publisher: string;
  number: string;
  edition?: string;
  familyKey: string;
}

const PUBLISHERS = [
  "AS/NZS",
  "ISO/IEC",
  "EN IEC",
  "GB/T",
  "BS EN",
  "ASTM",
  "IEEE",
  "IEC",
  "ISO",
  "UL",
  "GB",
  "EN",
  "DIN",
  "JIS",
] as const;

function normalizeIdentifierText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[‐‑‒–—−]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function identity(
  publisher: string,
  number: string,
  edition?: string
): StandardIdentity {
  return {
    publisher,
    number,
    edition: edition || undefined,
    familyKey: `${publisher}:${number}`,
  };
}

export function normalizeStandardIdentifier(value: string): string | null {
  const parsed = parseStandardIdentifier(value);
  if (!parsed) return null;
  return `${parsed.publisher} ${parsed.number}${
    parsed.edition ? `:${parsed.edition}` : ""
  }`;
}

export function parseStandardIdentifier(
  value: string
): StandardIdentity | null {
  const normalized = normalizeIdentifierText(value).toUpperCase();
  for (const publisher of PUBLISHERS) {
    const match = normalized.match(
      new RegExp(
        `^${publisher.replace("/", "\\/")}\\s+(\\d+(?:[.-]\\d+)*)(?:\\s*:\\s*((?:19|20)\\d{2}))?$`
      )
    );
    if (match) return identity(publisher, match[1], match[2]);
  }
  return null;
}

function standardIdentifierPattern(): RegExp {
  const publishers = PUBLISHERS.map((publisher) =>
    publisher.replace("/", "\\/")
  ).join("|");
  return new RegExp(
    `(?<![A-Z0-9/])(${publishers})\\s+(\\d+(?:[.-]\\d+)*)(?:\\s*:\\s*((?:19|20)\\d{2}))?(?!\\s*:\\s*\\d)`,
    "gi"
  );
}

export function removeStandardIdentifiers(text: string): string {
  return text.replace(standardIdentifierPattern(), " ");
}

export function extractStandardIdentifiers(text: string): StandardIdentity[] {
  const normalized = normalizeIdentifierText(text);
  const result: StandardIdentity[] = [];
  const seen = new Set<string>();
  const pattern = standardIdentifierPattern();
  for (const match of normalized.matchAll(pattern)) {
    const publisher = match[1].toUpperCase().replace(/\s+/g, " ");
    const parsed = identity(publisher, match[2].toUpperCase(), match[3]);
    const key = `${parsed.familyKey}:${parsed.edition ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(parsed);
  }
  return result;
}

export function extractStandardRefs(text: string): string[] {
  return extractStandardIdentifiers(text).map((item) =>
    normalizeStandardIdentifier(
      `${item.publisher} ${item.number}${item.edition ? `:${item.edition}` : ""}`
    )!
  );
}

export function standardScope(
  current: StandardIdentity[],
  card: StandardIdentity[]
): { allowed: boolean; score: 0 | 1; compatiblePairs: StandardIdentity[][] } {
  if (current.length === 0 || card.length === 0) {
    return { allowed: true, score: 0, compatiblePairs: [] };
  }
  const sameFamily = current.flatMap((left) =>
    card
      .filter((right) => left.familyKey === right.familyKey)
      .map((right) => [left, right])
  );
  if (sameFamily.length === 0) {
    return { allowed: false, score: 0, compatiblePairs: [] };
  }
  const compatiblePairs = sameFamily.filter(
    ([left, right]) =>
      !left.edition || !right.edition || left.edition === right.edition
  );
  return {
    allowed: compatiblePairs.length > 0,
    score: compatiblePairs.length > 0 ? 1 : 0,
    compatiblePairs,
  };
}

export function hasCompleteStandardMatch(
  current: StandardIdentity[],
  card: StandardIdentity[]
): boolean {
  return (
    current.length === 1 &&
    card.length === 1 &&
    current[0].familyKey === card[0].familyKey &&
    !!current[0].edition &&
    current[0].edition === card[0].edition
  );
}
