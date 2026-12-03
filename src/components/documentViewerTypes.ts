import type { Annotation } from "../services/annotations";
import type { InterpretationSession } from "../services/sessions";
import type { AppSettings } from "../services/settings";
import type { SelectionState } from "../services/selection";
import type {
  DocumentFormat,
  DocumentLocation,
  DocumentViewerState,
} from "../services/documents";

export interface DocumentViewerHandle {
  goTo(location: DocumentLocation): void;
}

export interface DocumentViewerProps {
  tabId?: string;
  filePath: string;
  fileHash?: string;
  format?: DocumentFormat;
  cachedBytes?: Uint8Array;
  onDocumentLoaded?: (filePath: string, bytes: Uint8Array) => void;
  onSelection?: (tabId: string, selection: SelectionState) => void;
  initialState?: DocumentViewerState & {
    pendingGotoPage?: number;
    pendingGotoPdfY?: number;
    pendingLocation?: DocumentLocation;
    pendingLocationHighlight?: boolean;
  };
  onStateChange?: (state: DocumentViewerState, tabId?: string) => void;
  onClearPendingGotoPage?: (tabId: string) => void;
  onClearPendingLocation?: (tabId: string) => void;
  annotations?: Annotation[];
  highlightedAnnotationId?: string | null;
  sessions?: InterpretationSession[];
  onAnnotationUpdate?: (
    id: string,
    patch: Partial<Omit<Annotation, "id">>
  ) => void;
  onAnnotationDelete?: (id: string) => void;
  onExplainClick?: (tabId: string, id: string) => void;
  onReinterpret?: (sessionId: string) => void;
  hoverTranslate?: boolean;
  settings: AppSettings;
  isFocused?: boolean;
  isActive?: boolean;
  autoFitToWidth?: boolean;
}
