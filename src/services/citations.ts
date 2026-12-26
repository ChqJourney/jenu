import {
  sessionDocumentHashes,
  type InterpretationMessage,
  type InterpretationSession,
} from "./sessions";
import { getStashFormat, getStashLocation, type StashItem } from "./stash";
import {
  isDocumentLocation,
  type DocumentFormat,
  type DocumentLocation,
} from "./documents";

export interface SourceEvidence {
  id: string;
  fileHash: string;
  fileName: string;
  format?: DocumentFormat;
  location?: DocumentLocation;
  /** @deprecated PDF 兼容字段，新代码请读取 location。 */
  page?: number;
  clause?: string;
  quote?: string;
  /** @deprecated PDF 兼容字段，新代码请读取 location。 */
  pdfY?: number;
  toolCallId?: string;
}

export interface CitationRef {
  evidenceId: string;
  label?: string;
}

export type CitationValidationStatus = "verified" | "invalid";

export interface ValidatedCitation extends CitationRef {
  evidence?: SourceEvidence;
  status: CitationValidationStatus;
}

export type PdfReferenceKind = "page" | "clause" | "table" | "figure";

export interface PdfReference {
  kind: PdfReferenceKind;
  label: string;
  normalizedId: string;
}

export interface CitationNavigation {
  citationId?: string;
  fileHash?: string;
  fileName?: string;
  format?: DocumentFormat;
  location?: DocumentLocation;
  page?: number;
  printedPage?: string;
  pdfY?: number;
  reference?: PdfReference;
  verified: boolean;
}

export const CITATION_MARKER_SOURCE = String.raw`(?<!\[)(?:\[\[cite:([A-Za-z0-9_-]+)\]\]|\[cite:([A-Za-z0-9_-]+)\])(?!\])`;
const MARKER_PATTERN = new RegExp(CITATION_MARKER_SOURCE, "g");

export function createEvidenceId(): string {
  return `src-${crypto.randomUUID()}`;
}

export function evidenceFromStash(item: StashItem): SourceEvidence {
  const location = getStashLocation(item.source);
  return {
    id: `stash-${item.id}`,
    fileHash: item.source.fileHash,
    fileName: item.source.fileName,
    format: getStashFormat(item.source),
    location,
    page: location.kind === "pdf" ? location.page : undefined,
    quote: item.text,
    pdfY: location.kind === "pdf" ? location.pdfY : undefined,
  };
}

export function extractCitationRefs(content: string): CitationRef[] {
  const refs: CitationRef[] = [];
  const seen = new Set<string>();
  for (const match of content.matchAll(MARKER_PATTERN)) {
    const evidenceId = match[1] ?? match[2];
    if (seen.has(evidenceId)) continue;
    seen.add(evidenceId);
    refs.push({ evidenceId });
  }
  return refs;
}

export function stripCitationMarkers(content: string): string {
  return content
    .replace(MARKER_PATTERN, "")
    .replace(/[ \t]+([。！？；，,.!?;])/g, "$1");
}

export function collectSessionEvidence(
  session: InterpretationSession
): Map<string, SourceEvidence> {
  const evidence = new Map<string, SourceEvidence>();
  for (const source of session.sources) {
    const item = evidenceFromStash(source);
    evidence.set(item.id, item);
  }
  for (const message of session.messages) {
    for (const item of message.evidence ?? []) {
      if (!item.id || evidence.has(item.id)) continue;
      evidence.set(item.id, item);
    }
  }
  return evidence;
}

function evidenceIsWellFormed(evidence: SourceEvidence): boolean {
  const legacyPdfValid =
    Number.isInteger(evidence.page) &&
    (evidence.page ?? 0) > 0 &&
    (evidence.pdfY === undefined ||
      (Number.isFinite(evidence.pdfY) && evidence.pdfY >= 0));
  return (
    evidence.id.length > 0 &&
    evidence.fileHash.length > 0 &&
    evidence.fileName.length > 0 &&
    (isDocumentLocation(evidence.location) || legacyPdfValid)
  );
}

export function validateMessageCitations(
  session: InterpretationSession,
  message: InterpretationMessage
): ValidatedCitation[] {
  const evidenceById = collectSessionEvidence(session);
  const allowedHashes = sessionDocumentHashes(session);
  const extractedRefs = extractCitationRefs(message.content);
  const refs =
    extractedRefs.length > 0 ? extractedRefs : (message.citations ?? []);
  return refs.map((ref) => {
    const evidence = evidenceById.get(ref.evidenceId);
    const verified =
      evidence !== undefined &&
      evidence.id === ref.evidenceId &&
      evidenceIsWellFormed(evidence) &&
      (allowedHashes.size === 0 || allowedHashes.has(evidence.fileHash)) &&
      (evidence.toolCallId === undefined ||
        session.messages.some(
          (candidate) =>
            candidate.role === "tool" &&
            candidate.toolCallId === evidence.toolCallId &&
            candidate.evidence?.some((item) => item.id === evidence.id)
        ));
    return {
      ...ref,
      evidence: verified ? evidence : undefined,
      status: verified ? "verified" : "invalid",
    };
  });
}

export function citationNavigation(
  citation: ValidatedCitation
): CitationNavigation {
  const evidence = citation.evidence;
  return {
    citationId: citation.evidenceId,
    fileHash: evidence?.fileHash,
    fileName: evidence?.fileName,
    format: evidence?.format,
    location: evidence?.location,
    page: evidence?.page,
    pdfY: evidence?.pdfY,
    verified: citation.status === "verified",
  };
}
