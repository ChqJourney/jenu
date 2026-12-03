import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import type { Annotation } from "../services/annotations";
import type { InterpretationSession } from "../services/sessions";
import type { AppSettings } from "../services/settings";
import type { SelectionState } from "../services/selection";
import {
  type DocumentFormat,
  type DocumentLocation,
  type DocumentModel,
  type DocumentViewerState,
} from "../services/documents";
import {
  scrollToFlowLocation,
  searchFlowBlocks,
  selectFlowBlocksInRect,
  type FlowRect,
} from "../services/flowDocument";
import FlowAnnotationLayer from "./FlowAnnotationLayer";
import Icon from "./Icon";
import "./FlowDocumentFrame.css";

export interface FlowViewerHandle {
  goTo(location: DocumentLocation): void;
}

const CLICK_DRAG_THRESHOLD = 10;

interface FlowDocumentFrameProps {
  tabId?: string;
  filePath: string;
  fileHash?: string;
  format: Exclude<DocumentFormat, "pdf">;
  model: DocumentModel;
  children: React.ReactNode;
  initialState?: DocumentViewerState & {
    pendingLocation?: DocumentLocation;
    pendingLocationHighlight?: boolean;
  };
  onSelection?: (tabId: string, selection: SelectionState) => void;
  onStateChange?: (state: DocumentViewerState, tabId?: string) => void;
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
  settings: AppSettings;
  isFocused?: boolean;
  isActive?: boolean;
}

const FlowDocumentFrame = forwardRef<FlowViewerHandle, FlowDocumentFrameProps>(
  function FlowDocumentFrame(
    {
      tabId,
      filePath,
      fileHash = "",
      format,
      model,
      children,
      initialState,
      onSelection,
      onStateChange,
      onClearPendingLocation,
      annotations = [],
      highlightedAnnotationId,
      sessions,
      onAnnotationUpdate,
      onAnnotationDelete,
      onExplainClick,
      onReinterpret,
      settings,
      isFocused = true,
      isActive = true,
    },
    ref
  ) {
    const { t } = useTranslation();
    const [fontScale, setFontScale] = useState(initialState?.fontScale ?? 1);
    const [outlineOpen, setOutlineOpen] = useState(false);
    const [searchOpen, setSearchOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [activeMatch, setActiveMatch] = useState(-1);
    const [activeBlockId, setActiveBlockId] = useState<string | null>(null);
    const [highlightedBlockId, setHighlightedBlockId] = useState<string | null>(
      null
    );
    const [container, setContainer] = useState<HTMLDivElement | null>(null);
    const [content, setContent] = useState<HTMLDivElement | null>(null);
    const [dragRect, setDragRect] = useState<FlowRect | null>(null);
    const [selectedRect, setSelectedRect] = useState<FlowRect | null>(null);
    const dragStartRef = useRef<{ x: number; y: number } | null>(null);
    const suppressClickRef = useRef(false);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
      null
    );
    const restoredRef = useRef(false);
    const fileName = filePath.split(/[\\/]/).pop() ?? filePath;

    const matches = useMemo(
      () => searchFlowBlocks(model.blocks, query),
      [model.blocks, query]
    );

    const reportState = useCallback(
      (
        scrollTop?: number,
        currentBlockId?: string,
        location?: DocumentLocation,
        nextFontScale = fontScale
      ) => {
        onStateChange?.(
          {
            fontScale: nextFontScale,
            scrollTop,
            location,
            currentBlockId:
              currentBlockId ?? activeBlockId ?? initialState?.currentBlockId,
          },
          tabId
        );
      },
      [
        activeBlockId,
        fontScale,
        initialState?.currentBlockId,
        onStateChange,
        tabId,
      ]
    );

    const highlightBlock = useCallback((blockId: string) => {
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current);
      }
      setHighlightedBlockId(blockId);
      highlightTimerRef.current = setTimeout(() => {
        setHighlightedBlockId(null);
        highlightTimerRef.current = null;
      }, 1400);
    }, []);

    const goTo = useCallback(
      (location: DocumentLocation, highlight = true) => {
        if (!container || location.kind !== "flow") return;
        if (scrollToFlowLocation(container, location)) {
          setActiveBlockId(location.start.blockId);
          if (highlight) highlightBlock(location.start.blockId);
          reportState(container.scrollTop, location.start.blockId, location);
          if (tabId) onClearPendingLocation?.(tabId);
        }
      },
      [container, highlightBlock, onClearPendingLocation, reportState, tabId]
    );

    useImperativeHandle(ref, () => ({ goTo }), [goTo]);

    useEffect(() => {
      if (!container || restoredRef.current) return;
      restoredRef.current = true;
      const frame = requestAnimationFrame(() => {
        if (initialState?.scrollTop !== undefined) {
          container.scrollTop = initialState.scrollTop;
        }
      });
      return () => cancelAnimationFrame(frame);
    }, [container, goTo, initialState]);

    useEffect(() => {
      if (!container || !initialState?.pendingLocation) return;
      goTo(
        initialState.pendingLocation,
        initialState.pendingLocationHighlight !== false
      );
    }, [
      container,
      goTo,
      initialState?.pendingLocation,
      initialState?.pendingLocationHighlight,
    ]);

    useEffect(() => {
      if (!highlightedBlockId || !container) return;
      const blocks = Array.from(
        container.querySelectorAll<HTMLElement>("[data-block-id]")
      );
      const highlighted = blocks.find(
        (block) => block.dataset.blockId === highlightedBlockId
      );
      highlighted?.classList.add("flow-block-active");
      return () => highlighted?.classList.remove("flow-block-active");
    }, [highlightedBlockId, container, children]);

    useEffect(() => {
      const handleKeyDown = (event: KeyboardEvent) => {
        if (!isFocused || !isActive) return;
        if (
          (event.ctrlKey || event.metaKey) &&
          event.key.toLowerCase() === "f"
        ) {
          event.preventDefault();
          setSearchOpen(true);
          setTimeout(() => searchInputRef.current?.focus(), 0);
        } else if (event.key === "Escape" && searchOpen) {
          setSearchOpen(false);
        }
      };
      window.addEventListener("keydown", handleKeyDown);
      return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isFocused, isActive, searchOpen]);

    useEffect(
      () => () => {
        if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
        if (highlightTimerRef.current) {
          clearTimeout(highlightTimerRef.current);
        }
      },
      []
    );

    const handleScroll = () => {
      if (!container) return;
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = setTimeout(() => {
        const containerRect = container.getBoundingClientRect();
        const current = Array.from(
          container.querySelectorAll<HTMLElement>("[data-block-id]")
        ).find(
          (block) =>
            block.getBoundingClientRect().bottom > containerRect.top + 72
        );
        if (current?.dataset.blockId) setActiveBlockId(current.dataset.blockId);
        const currentLocation: DocumentLocation | undefined = current?.dataset
          .blockId
          ? {
              kind: "flow",
              start: {
                blockId: current.dataset.blockId,
                blockIndex: Number(current.dataset.blockIndex ?? 0),
                offset: 0,
              },
              end: {
                blockId: current.dataset.blockId,
                blockIndex: Number(current.dataset.blockIndex ?? 0),
                offset: 0,
              },
              section: current.dataset.section || undefined,
            }
          : undefined;
        reportState(
          container.scrollTop,
          current?.dataset.blockId,
          currentLocation
        );
      }, 120);
    };

    const getMousePoint = (event: React.MouseEvent) => {
      const rect = content?.getBoundingClientRect();
      return {
        x: event.clientX - (rect?.left ?? 0),
        y: event.clientY - (rect?.top ?? 0),
      };
    };

    const handleMouseDown = (event: React.MouseEvent) => {
      if (
        event.button !== 0 ||
        !content ||
        !content.contains(event.target as Node) ||
        (event.target as Element).closest(".flow-annotation-layer")
      ) {
        return;
      }
      event.preventDefault();
      window.getSelection()?.removeAllRanges();
      dragStartRef.current = getMousePoint(event);
      suppressClickRef.current = false;
      setDragRect(null);
      setSelectedRect(null);
    };

    const handleMouseMove = (event: React.MouseEvent) => {
      const start = dragStartRef.current;
      if (!start) return;
      const point = getMousePoint(event);
      setDragRect({
        x: Math.min(start.x, point.x),
        y: Math.min(start.y, point.y),
        width: Math.abs(point.x - start.x),
        height: Math.abs(point.y - start.y),
      });
    };

    const handleMouseUp = (event: React.MouseEvent) => {
      const start = dragStartRef.current;
      if (!start || !content) return;
      const point = getMousePoint(event);
      dragStartRef.current = null;
      setDragRect(null);
      if (
        Math.hypot(point.x - start.x, point.y - start.y) < CLICK_DRAG_THRESHOLD
      ) {
        return;
      }
      suppressClickRef.current = true;
      const selection = selectFlowBlocksInRect(content, model.blocks, {
        x: Math.min(start.x, point.x),
        y: Math.min(start.y, point.y),
        width: Math.abs(point.x - start.x),
        height: Math.abs(point.y - start.y),
      });
      setSelectedRect(selection?.bounds ?? null);
      if (selection?.text && tabId && onSelection) {
        onSelection(tabId, {
          text: selection.text,
          x: event.clientX,
          y: event.clientY,
          location: selection.location,
          format,
        });
      }
    };

    const handleMouseLeave = () => {
      dragStartRef.current = null;
      setDragRect(null);
    };

    const changeFontScale = (delta: number) => {
      setFontScale((current) => {
        const next = Math.min(2, Math.max(0.75, current + delta));
        setTimeout(
          () => reportState(container?.scrollTop, undefined, undefined, next),
          0
        );
        return next;
      });
    };

    const activateSearchMatch = (index: number) => {
      if (matches.length === 0) return;
      const normalized = (index + matches.length) % matches.length;
      setActiveMatch(normalized);
      goTo(matches[normalized].location);
    };

    return (
      <div className="flow-viewer">
        <div className="flow-controls">
          <div className="flow-controls-left">
            <button
              className={`icon-btn ${outlineOpen ? "active" : ""}`}
              onClick={() => setOutlineOpen((open) => !open)}
              disabled={model.outline.length === 0}
              aria-label={t("document.outline")}
              title={t("document.outline")}
            >
              <Icon name="table-of-contents" size={16} />
            </button>
            <button
              className={`icon-btn ${searchOpen ? "active" : ""}`}
              onClick={() => setSearchOpen((open) => !open)}
              aria-label={t("pdf.toggleSearch")}
              title={t("pdf.toggleSearch")}
            >
              <Icon name="search" size={16} />
            </button>
          </div>
          <div className="flow-controls-right">
            <button
              className="icon-btn"
              onClick={() => changeFontScale(-0.1)}
              aria-label={t("pdf.zoomOut")}
              title={t("document.fontScale")}
            >
              <Icon name="zoom-out" size={16} />
            </button>
            <span className="flow-font-scale">
              {Math.round(fontScale * 100)}%
            </span>
            <button
              className="icon-btn"
              onClick={() => changeFontScale(0.1)}
              aria-label={t("pdf.zoomIn")}
              title={t("document.fontScale")}
            >
              <Icon name="zoom-in" size={16} />
            </button>
          </div>
        </div>
        <div className="flow-viewer-body">
          {outlineOpen && (
            <aside className="flow-outline">
              {model.outline.map((item) => {
                const block = model.blocks[item.blockIndex];
                return (
                  <button
                    key={item.id}
                    style={{ paddingLeft: `${12 + (item.level - 1) * 16}px` }}
                    onClick={() =>
                      block &&
                      goTo({
                        kind: "flow",
                        start: {
                          blockId: block.id,
                          blockIndex: block.index,
                          offset: 0,
                        },
                        end: {
                          blockId: block.id,
                          blockIndex: block.index,
                          offset: 0,
                        },
                        section: block.section,
                      })
                    }
                  >
                    {item.title}
                  </button>
                );
              })}
            </aside>
          )}
          <div
            className="flow-scroll-container"
            ref={setContainer}
            onScroll={handleScroll}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseLeave}
            onClickCapture={(event) => {
              if (!suppressClickRef.current) return;
              suppressClickRef.current = false;
              event.preventDefault();
              event.stopPropagation();
            }}
            tabIndex={0}
          >
            <div
              ref={setContent}
              className={`flow-document-content flow-${format}`}
              style={{ fontSize: `${fontScale}em` }}
            >
              {children}
              {dragRect && (
                <div
                  className="flow-selection-rect document-selection-rect"
                  style={{
                    left: dragRect.x,
                    top: dragRect.y,
                    width: dragRect.width,
                    height: dragRect.height,
                  }}
                />
              )}
              {selectedRect && (
                <div
                  className="flow-text-highlight document-text-highlight"
                  style={{
                    left: selectedRect.x,
                    top: selectedRect.y,
                    width: selectedRect.width,
                    height: selectedRect.height,
                  }}
                />
              )}
              <FlowAnnotationLayer
                container={container}
                annotations={annotations}
                fileHash={fileHash}
                fileName={fileName}
                sessions={sessions}
                highlightedId={highlightedAnnotationId}
                onUpdate={onAnnotationUpdate ?? (() => {})}
                onDelete={onAnnotationDelete ?? (() => {})}
                onExplainClick={(id) => tabId && onExplainClick?.(tabId, id)}
                onReinterpret={onReinterpret}
                settings={settings}
              />
            </div>
          </div>
          {searchOpen && (
            <div className="flow-search-bar">
              <Icon name="search" size={16} />
              <input
                ref={searchInputRef}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveMatch(-1);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    activateSearchMatch(
                      event.shiftKey
                        ? activeMatch <= 0
                          ? matches.length - 1
                          : activeMatch - 1
                        : activeMatch + 1
                    );
                  } else if (event.key === "Escape") {
                    setSearchOpen(false);
                  }
                }}
                placeholder={t("document.searchPlaceholder")}
                aria-label={t("document.searchPlaceholder")}
              />
              <span>
                {query.trim()
                  ? t("pdf.searchCount", {
                      current: matches.length ? activeMatch + 1 : 0,
                      total: matches.length,
                    })
                  : ""}
              </span>
              <button
                className="icon-btn"
                onClick={() =>
                  activateSearchMatch(
                    activeMatch <= 0 ? matches.length - 1 : activeMatch - 1
                  )
                }
                disabled={matches.length === 0}
                aria-label={t("pdf.previousSearchMatch")}
              >
                <Icon name="chevron-up" size={16} />
              </button>
              <button
                className="icon-btn"
                onClick={() => activateSearchMatch(activeMatch + 1)}
                disabled={matches.length === 0}
                aria-label={t("pdf.nextSearchMatch")}
              >
                <Icon name="chevron-down" size={16} />
              </button>
              <button
                className="icon-btn"
                onClick={() => setSearchOpen(false)}
                aria-label={t("pdf.closeSearch")}
              >
                <Icon name="close" size={16} />
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }
);

export default FlowDocumentFrame;
