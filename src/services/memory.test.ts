import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSession } from "./sessions";
import {
  applyMemoryEdit,
  buildFallbackMemorySummary,
  buildMemoryCard,
  loadMemory,
  parseMemorySummary,
  upsertMemory,
  validateMemoryCard,
  type MemoryCard,
} from "./memory";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const validSummary = {
  title: "正常温升测试的测量方法",
  takeaway: "关注测量部位、热电偶布置和稳定判定。",
  topics: ["温升测试", "热电偶"],
  standardRefs: ["iec 60335-1:2020"],
};

function card(id = "session-1"): MemoryCard {
  return {
    id,
    sessionId: id,
    title: "温升测试",
    takeaway: "关注测量部位。",
    topics: ["温升"],
    standardRefs: ["IEC 60335-1:2020"],
    queries: ["怎么测试"],
    documents: [{ fileHash: "hash", fileName: "a.pdf" }],
    createdAt: 1,
    updatedAt: 1,
    userEdited: false,
    refreshPending: false,
  };
}

describe("memory summary parsing", () => {
  beforeEach(() => invoke.mockReset());

  it("parses complete structured output and normalizes standards", () => {
    expect(parseMemorySummary(JSON.stringify(validSummary))).toEqual({
      kind: "structured",
      title: validSummary.title,
      summary: { ...validSummary, standardRefs: ["IEC 60335-1:2020"] },
    });
  });

  it("truncates structured titles to 60 Unicode characters", () => {
    const result = parseMemorySummary(
      JSON.stringify({ ...validSummary, title: "温".repeat(61) })
    );
    expect(result.kind).toBe("structured");
    if (result.kind === "structured") {
      expect(Array.from(result.title)).toHaveLength(60);
    }
  });

  it("keeps a valid title when memory fields are invalid", () => {
    expect(
      parseMemorySummary(JSON.stringify({ ...validSummary, topics: "温升" }))
    ).toEqual({ kind: "structured", title: validSummary.title });
    expect(
      parseMemorySummary(
        JSON.stringify({ ...validSummary, standardRefs: ["IEC"] })
      )
    ).toEqual({ kind: "structured", title: validSummary.title });
  });

  it.each([
    "```json\n{}\n```",
    `${JSON.stringify(validSummary)}\nextra`,
    '{"title":"残缺"',
    '[{"title":"数组"}]',
    `前缀 {"title":"伪造"}`,
    "x".repeat(61),
    "两行\n标题",
    "",
  ])("rejects malformed or ambiguous output: %s", (raw) => {
    expect(parseMemorySummary(raw).kind).toBe("invalid");
  });

  it("accepts only a short single-line plain title for compatibility", () => {
    expect(parseMemorySummary("正常温升测试")).toEqual({
      kind: "plainTitle",
      title: "正常温升测试",
    });
  });
});

describe("memory cards", () => {
  beforeEach(() => invoke.mockReset());

  it("accepts only model standard refs explicitly present in the session", () => {
    const session = createSession([], "IEC 60335-1:2020 的温升要求", "custom", {
      fileHash: "hash",
      fileName: "a.pdf",
    });
    session.messages.push({
      id: "answer",
      role: "assistant",
      content: "测量绕组温度",
      createdAt: 2,
    });
    const built = buildMemoryCard(session, {
      ...validSummary,
      standardRefs: ["IEC 60335-1:2020", "UL 1598"],
    });
    expect(built?.standardRefs).toEqual(["IEC 60335-1:2020"]);
    expect(built?.documents).toEqual([{ fileHash: "hash", fileName: "a.pdf" }]);
  });

  it("builds a bounded local fallback without inferring standards", () => {
    const session = createSession([], "UL 1598 温升怎么测", "custom");
    const fallback = buildFallbackMemorySummary(
      session,
      "正常温升测试",
      "## 测量方法\n**布置热电偶**并等待稳定。[[cite:source-1]][cite:source-2]"
    );
    expect(fallback).toEqual({
      title: "正常温升测试",
      takeaway: "测量方法 布置热电偶并等待稳定。",
      topics: ["正常温升测试"],
      standardRefs: ["UL 1598"],
    });
  });

  it("indexes only the raw custom question and never templated selection text", () => {
    const custom = createSession([], "模板中的完整选区", "custom");
    custom.initialQuery = "原始问题";
    expect(buildMemoryCard(custom, validSummary)?.queries).toEqual([
      "原始问题",
    ]);
    const existing = {
      ...card(),
      queries: ["原始问题", "后续追问"],
    };
    expect(buildMemoryCard(custom, validSummary, existing)?.queries).toEqual([
      "原始问题",
      "后续追问",
    ]);

    const selection = createSession([], "模板中的完整选区", "explain");
    selection.sources.push({
      id: "stash",
      text: "完整选区原文",
      createdAt: 1,
      source: {
        tabId: "tab",
        fileName: "a.pdf",
        filePath: "/a.pdf",
        fileHash: "hash",
        location: { kind: "pdf", page: 1, pdfX: 0, pdfY: 1 },
      },
    });
    expect(buildMemoryCard(selection, validSummary)?.queries).toEqual([]);
  });

  it("locks all editable fields when the user takes over a pending card", () => {
    const edited = applyMemoryEdit(
      { ...card(), refreshPending: true },
      {
        title: "新标题",
        takeaway: "新理解",
        topics: ["新主题"],
        queries: ["新问题"],
      },
      99
    );
    expect(edited).toMatchObject({
      userEdited: true,
      refreshPending: false,
      updatedAt: 99,
      title: "新标题",
      queries: ["新问题"],
    });
  });

  it("validates ids and all persisted list limits", () => {
    expect(validateMemoryCard(card())).toBeNull();
    expect(validateMemoryCard({ ...card(), id: "../bad" })).toBeTruthy();
    expect(
      validateMemoryCard({ ...card(), topics: Array(9).fill("主题") })
    ).toBeTruthy();
    expect(
      validateMemoryCard({ ...card(), takeaway: "x".repeat(501) })
    ).toBeTruthy();
  });

  it("loads and upserts through the backend", async () => {
    invoke.mockResolvedValueOnce({ schemaVersion: 1, cards: [card()] });
    await expect(loadMemory()).resolves.toEqual([card()]);
    invoke.mockResolvedValueOnce(undefined);
    await upsertMemory(card());
    expect(invoke).toHaveBeenLastCalledWith("upsert_memory", { card: card() });
  });
});
