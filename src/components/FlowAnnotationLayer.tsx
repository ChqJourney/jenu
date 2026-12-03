import { useEffect, useState } from "react";
import type { Annotation } from "../services/annotations";
import type { InterpretationSession } from "../services/sessions";
import type { AppSettings } from "../services/settings";
import { findFlowBlock } from "../services/flowDocument";
import Icon from "./Icon";
import TranslatePopup from "./TranslatePopup";
import InterpretPopup from "./InterpretPopup";
import CommentPopup from "./CommentPopup";
import "./FlowAnnotationLayer.css";

interface FlowAnnotationLayerProps {
  container: HTMLElement | null;
  annotations: Annotation[];
  fileHash: string;
  fileName: string;
  sessions?: InterpretationSession[];
  highlightedId?: string | null;
  onUpdate: (id: string, patch: Partial<Omit<Annotation, "id">>) => void;
  onDelete: (id: string) => void;
  onExplainClick: (id: string) => void;
  onReinterpret?: (sessionId: string) => void;
  settings: AppSettings;
}

interface Point {
  x: number;
  y: number;
}

export default function FlowAnnotationLayer({
  container,
  annotations,
  fileHash,
  fileName,
  sessions,
  highlightedId,
  onUpdate,
  onDelete,
  onExplainClick,
  onReinterpret,
  settings,
}: FlowAnnotationLayerProps) {
  const [openPopupId, setOpenPopupId] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Record<string, Point>>({});
  const [, setLayoutVersion] = useState(0);

  useEffect(() => {
    if (!container) return;
    const observer = new ResizeObserver(() =>
      setLayoutVersion((version) => version + 1)
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, [container]);

  const update = (
    annotation: Annotation,
    patch: Partial<Omit<Annotation, "id">>
  ) => {
    if (patch.position) {
      setOverrides((current) => ({
        ...current,
        [annotation.id]: { x: patch.position!.x, y: patch.position!.y },
      }));
    }
    const { position: _position, ...persistentPatch } = patch;
    if (Object.keys(persistentPatch).length > 0) {
      onUpdate(annotation.id, persistentPatch);
    }
  };

  if (!container) return null;
  const containerRect = container.getBoundingClientRect();
  const visible = annotations.filter(
    (annotation) =>
      annotation.anchor?.kind === "flow" &&
      (annotation.fileHash === fileHash || (!annotation.fileHash && !fileHash))
  );

  return (
    <div className="flow-annotation-layer">
      {visible.map((annotation) => {
        if (annotation.anchor?.kind !== "flow") return null;
        const block = findFlowBlock(container, annotation.anchor.start.blockId);
        if (!block) return null;
        const rect = block.getBoundingClientRect();
        const fallback = {
          x: rect.right - containerRect.left + container.scrollLeft + 8,
          y: rect.top - containerRect.top + container.scrollTop,
        };
        const point = overrides[annotation.id] ?? fallback;
        const visualAnnotation: Annotation = {
          ...annotation,
          position: { page: 1, x: point.x, y: point.y },
        };
        const linkedSession = annotation.sessionId
          ? sessions?.find((session) => session.id === annotation.sessionId)
          : undefined;
        const interpretedStash =
          annotation.type === "stash" &&
          annotation.interpretedGroupSize !== undefined &&
          annotation.interpretedIndex !== undefined;
        const popupOpen = openPopupId === annotation.id;
        const clickable =
          annotation.type !== "stash" || Boolean(interpretedStash);
        return (
          <div key={annotation.id}>
            <button
              type="button"
              className={`flow-annotation-marker ${annotation.type} ${
                highlightedId === annotation.id ? "highlighted" : ""
              } ${linkedSession?.isStreaming ? "pending" : ""}`}
              style={{ left: point.x, top: point.y }}
              aria-label={annotation.type}
              onClick={() => {
                if (!clickable) return;
                if (annotation.type === "translate") {
                  onUpdate(annotation.id, { hidden: !annotation.hidden });
                } else {
                  setOpenPopupId(popupOpen ? null : annotation.id);
                }
              }}
            >
              <Icon
                name={
                  annotation.type === "translate"
                    ? "translate"
                    : annotation.type === "comment"
                      ? "comment"
                      : annotation.type === "stash"
                        ? "stash"
                        : "explain"
                }
                size={12}
              />
            </button>
            {annotation.type === "translate" && !annotation.hidden && (
              <TranslatePopup
                annotation={visualAnnotation}
                scale={1}
                settings={settings}
                fileName={fileName}
                onUpdate={(patch) => update(annotation, patch)}
                onHide={() => onUpdate(annotation.id, { hidden: true })}
                onClose={() => onDelete(annotation.id)}
              />
            )}
            {annotation.type === "comment" && popupOpen && (
              <CommentPopup
                annotation={visualAnnotation}
                scale={1}
                onUpdate={(patch) => update(annotation, patch)}
                onHide={() => setOpenPopupId(null)}
                onClose={() => {
                  setOpenPopupId(null);
                  onDelete(annotation.id);
                }}
              />
            )}
            {(annotation.type === "explain" || interpretedStash) &&
              popupOpen && (
                <InterpretPopup
                  annotation={visualAnnotation}
                  scale={1}
                  variant={
                    annotation.type === "explain"
                      ? "explain"
                      : "interpretedStash"
                  }
                  session={linkedSession}
                  onGotoSession={() => {
                    setOpenPopupId(null);
                    onExplainClick(annotation.id);
                  }}
                  onReinterpret={
                    linkedSession && onReinterpret
                      ? () => onReinterpret(linkedSession.id)
                      : undefined
                  }
                  onDelete={() => {
                    setOpenPopupId(null);
                    onDelete(annotation.id);
                  }}
                  onClose={() => setOpenPopupId(null)}
                />
              )}
          </div>
        );
      })}
    </div>
  );
}
