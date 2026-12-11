interface FenceState {
  marker: "`" | "~";
  length: number;
}

function openingFence(line: string): FenceState | undefined {
  const match = line.match(/^[ ]{0,3}(`{3,}|~{3,})/);
  if (!match) return undefined;
  return {
    marker: match[1][0] as FenceState["marker"],
    length: match[1].length,
  };
}

function isClosingFence(line: string, fence: FenceState): boolean {
  const match = line.match(/^[ ]{0,3}(`+|~+)[ \t]*\r?$/);
  return Boolean(
    match && match[1][0] === fence.marker && match[1].length >= fence.length
  );
}

function backslashRunBefore(value: string, index: number): number {
  let count = 0;
  for (
    let cursor = index - 1;
    cursor >= 0 && value[cursor] === "\\";
    cursor--
  ) {
    count++;
  }
  return count;
}

function isUnescapedDelimiter(value: string, index: number): boolean {
  return backslashRunBefore(value, index) % 2 === 0;
}

function findClosingDelimiter(
  value: string,
  delimiter: "\\)" | "\\]",
  start: number
): number {
  let index = value.indexOf(delimiter, start);
  while (index >= 0 && !isUnescapedDelimiter(value, index)) {
    index = value.indexOf(delimiter, index + 2);
  }
  return index;
}

function findInlineCodeEnd(
  value: string,
  start: number,
  length: number
): number {
  let cursor = start;
  while (cursor < value.length) {
    if (value[cursor] !== "`") {
      cursor++;
      continue;
    }
    let end = cursor + 1;
    while (value[end] === "`") end++;
    if (end - cursor === length) return end;
    cursor = end;
  }
  return -1;
}

function svgFence(source: string): string {
  let longestRun = 2;
  for (const match of source.matchAll(/`{3,}/g)) {
    longestRun = Math.max(longestRun, match[0].length);
  }
  return "`".repeat(longestRun + 1);
}

function normalizeTextSegment(segment: string): string {
  let result = "";
  let cursor = 0;

  while (cursor < segment.length) {
    if (segment[cursor] === "`") {
      let runEnd = cursor + 1;
      while (segment[runEnd] === "`") runEnd++;
      const codeEnd = findInlineCodeEnd(segment, runEnd, runEnd - cursor);
      if (codeEnd >= 0) {
        result += segment.slice(cursor, codeEnd);
        cursor = codeEnd;
        continue;
      }
    }

    if (
      segment.slice(cursor, cursor + 4).toLowerCase() === "<svg" &&
      /[\s>]/.test(segment[cursor + 4] ?? "")
    ) {
      const closing = /<\/svg\s*>/gi;
      closing.lastIndex = cursor + 4;
      const match = closing.exec(segment);
      if (match) {
        const source = segment.slice(cursor, closing.lastIndex);
        const fence = svgFence(source);
        result += `\n\n${fence}svg\n${source}\n${fence}\n\n`;
        cursor = closing.lastIndex;
        continue;
      }
    }

    const delimiter = segment.slice(cursor, cursor + 2);
    if (
      (delimiter === "\\(" || delimiter === "\\[") &&
      isUnescapedDelimiter(segment, cursor)
    ) {
      const closingDelimiter = delimiter === "\\(" ? "\\)" : "\\]";
      const closingIndex = findClosingDelimiter(
        segment,
        closingDelimiter,
        cursor + 2
      );
      if (closingIndex >= 0) {
        const formula = segment.slice(cursor + 2, closingIndex);
        result +=
          delimiter === "\\("
            ? `$${formula}$`
            : `\n\n$$\n${formula.trim()}\n$$\n\n`;
        cursor = closingIndex + 2;
        continue;
      }
    }

    result += segment[cursor];
    cursor++;
  }

  return result;
}

export function normalizeAiMarkdown(content: string): string {
  const output: string[] = [];
  let plainLines: string[] = [];
  let fence: FenceState | undefined;

  const flushPlainLines = () => {
    if (plainLines.length === 0) return;
    output.push(normalizeTextSegment(plainLines.join("\n")));
    plainLines = [];
  };

  for (const line of content.split("\n")) {
    if (fence) {
      output.push(line);
      if (isClosingFence(line, fence)) fence = undefined;
      continue;
    }

    const opening = openingFence(line);
    if (opening) {
      flushPlainLines();
      output.push(line);
      fence = opening;
    } else {
      plainLines.push(line);
    }
  }
  flushPlainLines();

  return output.join("\n");
}
