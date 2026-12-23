import { invoke } from "@tauri-apps/api/core";
import type { InterpretationSession } from "./sessions";
import { stripCitationMarkers } from "./citations";
import {
  extractStandardRefs,
  normalizeStandardIdentifier,
} from "./standardIdentifiers";

export const MEMORY_CAPACITY = 500;
export const MEMORY_SCHEMA_VERSION = 1;

export interface MemoryDocumentRef {
  fileHash: string;
  fileName: string;
}

export interface MemoryCard {
  id: string;
  sessionId: string;
  title: string;
  takeaway: string;
  topics: string[];
  standardRefs: string[];
  queries: string[];
  documents: MemoryDocumentRef[];
  createdAt: number;
  updatedAt: number;
  lastUsedAt?: number;
  userEdited: boolean;
  refreshPending: boolean;
}

export interface MemorySummary {
  title: string;
  takeaway: string;
  topics: string[];
  standardRefs: string[];
}

export type ParsedMemorySummary =
  | { kind: "structured"; title: string; summary?: MemorySummary }
  | { kind: "plainTitle"; title: string }
  | { kind: "invalid" };

export interface MemoryEditInput {
  title: string;
  takeaway: string;
  topics: string[];
  queries: string[];
}

interface MemoryStore {
  schemaVersion: number;
  cards: MemoryCard[];
}

function charLength(text: string): number {
  return Array.from(text).length;
}

function hasControlCharacters(text: string): boolean {
  return Array.from(text).some((char) => {
    const code = char.codePointAt(0) ?? 0;
    return code <= 31 || code === 127;
  });
}

export function truncateUnicode(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(0, max).join("") : text;
}

function validStringList(
  value: unknown,
  maxItems: number,
  maxLength: number,
  allowEmpty = false
): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= maxItems &&
    value.every(
      (item) =>
        typeof item === "string" &&
        (allowEmpty || item.trim().length > 0) &&
        charLength(item.trim()) <= maxLength
    )
  );
}

export function validateMemoryCard(card: MemoryCard): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(card.id) || card.id !== card.sessionId) {
    return "Invalid memory session id";
  }
  if (!card.title.trim() || charLength(card.title.trim()) > 60) {
    return "Memory title must contain 1–60 characters";
  }
  if (!card.takeaway.trim() || charLength(card.takeaway.trim()) > 500) {
    return "Memory takeaway must contain 1–500 characters";
  }
  if (!validStringList(card.topics, 8, 40)) {
    return "Memory topics exceed their limit";
  }
  if (
    !validStringList(card.standardRefs, 4, 60) ||
    card.standardRefs.some((ref) => !normalizeStandardIdentifier(ref))
  ) {
    return "Memory standard references are invalid";
  }
  if (!validStringList(card.queries, 5, 300)) {
    return "Memory queries exceed their limit";
  }
  if (
    !Array.isArray(card.documents) ||
    card.documents.some(
      (doc) =>
        typeof doc.fileHash !== "string" ||
        !doc.fileHash.trim() ||
        typeof doc.fileName !== "string" ||
        !doc.fileName.trim()
    )
  ) {
    return "Memory document references are invalid";
  }
  return null;
}

export function parseMemorySummary(raw: string): ParsedMemorySummary {
  const text = raw.trim();
  if (!text) return { kind: "invalid" };
  if (text.startsWith("{")) {
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      return { kind: "invalid" };
    }
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return { kind: "invalid" };
    }
    const candidate = value as Record<string, unknown>;
    if (
      typeof candidate.title !== "string" ||
      !candidate.title.trim() ||
      /[\r\n\0]/.test(candidate.title)
    ) {
      return { kind: "invalid" };
    }
    const title = truncateUnicode(candidate.title.trim(), 60);
    if (
      typeof candidate.takeaway !== "string" ||
      !candidate.takeaway.trim() ||
      charLength(candidate.takeaway.trim()) > 500 ||
      !validStringList(candidate.topics, 8, 40) ||
      !validStringList(candidate.standardRefs, 4, 60)
    ) {
      return { kind: "structured", title };
    }
    const standardRefs: string[] = [];
    for (const ref of candidate.standardRefs) {
      const normalized = normalizeStandardIdentifier(ref);
      if (!normalized) return { kind: "structured", title };
      if (!standardRefs.includes(normalized)) standardRefs.push(normalized);
    }
    return {
      kind: "structured",
      title,
      summary: {
        title,
        takeaway: candidate.takeaway.trim(),
        topics: candidate.topics.map((topic) => topic.trim()),
        standardRefs,
      },
    };
  }
  if (
    charLength(text) > 60 ||
    hasControlCharacters(text) ||
    text.startsWith("[") ||
    text.startsWith("```") ||
    /\{"title"|"takeaway"\s*:|"topics"\s*:|"standardRefs"\s*:/.test(text)
  ) {
    return { kind: "invalid" };
  }
  return { kind: "plainTitle", title: text };
}

export function buildFallbackMemorySummary(
  session: InterpretationSession,
  title: string,
  finalContent: string
): MemorySummary | null {
  const takeaway = truncateUnicode(
    stripCitationMarkers(finalContent)
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/^\s*>\s?/gm, "")
      .replace(/\*\*/g, "")
      .replace(/\s+/g, " ")
      .trim(),
    400
  );
  if (!takeaway) return null;
  const localText = [
    ...session.messages.map((message) => message.content),
    ...session.sources.map((source) => source.text),
  ].join("\n");
  return {
    title,
    takeaway,
    topics: [truncateUnicode(title.trim(), 40)],
    standardRefs: extractStandardRefs(localText).slice(0, 4),
  };
}

export function buildMemoryCard(
  session: InterpretationSession,
  summary: MemorySummary,
  existing?: MemoryCard,
  now = Date.now()
): MemoryCard | null {
  const localText = [
    ...session.messages
      .filter((message) => !message.error)
      .map((m) => m.content),
    ...session.sources.map((source) => source.text),
  ].join("\n");
  const localStandards = new Set(extractStandardRefs(localText));
  const standardRefs = summary.standardRefs.filter((ref) =>
    localStandards.has(ref)
  );
  const documents = new Map<string, MemoryDocumentRef>();
  for (const source of session.sources) {
    if (source.source.fileHash) {
      documents.set(source.source.fileHash, {
        fileHash: source.source.fileHash,
        fileName: source.source.fileName,
      });
    }
  }
  if (session.anchorFileHash && session.anchorFileName) {
    documents.set(session.anchorFileHash, {
      fileHash: session.anchorFileHash,
      fileName: session.anchorFileName,
    });
  }
  const currentQueries = session.initialQuery
    ? [truncateUnicode(session.initialQuery.trim(), 300)]
    : session.sources.length === 0
      ? session.messages
          .filter(
            (message) => message.role === "user" && message.content.trim()
          )
          .map((message) => truncateUnicode(message.content.trim(), 300))
      : [];
  const queries = [...currentQueries, ...(existing?.queries ?? [])]
    .filter((query, index, all) => query && all.indexOf(query) === index)
    .slice(-5);
  const card: MemoryCard = {
    id: session.id,
    sessionId: session.id,
    title: summary.title,
    takeaway: summary.takeaway,
    topics: summary.topics,
    standardRefs,
    queries,
    documents: Array.from(documents.values()),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    lastUsedAt: existing?.lastUsedAt,
    userEdited: false,
    refreshPending: false,
  };
  return validateMemoryCard(card) ? null : card;
}

export function applyMemoryEdit(
  card: MemoryCard,
  edit: MemoryEditInput,
  now = Date.now()
): MemoryCard {
  return {
    ...card,
    title: edit.title.trim(),
    takeaway: edit.takeaway.trim(),
    topics: edit.topics.map((topic) => topic.trim()),
    queries: edit.queries.map((query) => query.trim()),
    updatedAt: now,
    userEdited: true,
    refreshPending: false,
  };
}

export async function loadMemory(): Promise<MemoryCard[]> {
  const store = await invoke<MemoryStore>("load_memory");
  if (
    store.schemaVersion !== MEMORY_SCHEMA_VERSION ||
    !Array.isArray(store.cards)
  ) {
    throw new Error("Unsupported memory schema");
  }
  for (const card of store.cards) {
    const invalid = validateMemoryCard(card);
    if (invalid) throw new Error(invalid);
  }
  return store.cards;
}

export async function upsertMemory(card: MemoryCard): Promise<void> {
  const invalid = validateMemoryCard(card);
  if (invalid) throw new Error(invalid);
  await invoke("upsert_memory", { card });
}

export async function rekeyMemory(
  oldSessionId: string,
  newSessionId: string
): Promise<void> {
  await invoke("rekey_memory", { oldSessionId, newSessionId });
}

export async function deleteMemory(sessionId: string): Promise<void> {
  await invoke("delete_memory", { sessionId });
}

export async function clearMemory(): Promise<void> {
  await invoke("clear_memory");
}
