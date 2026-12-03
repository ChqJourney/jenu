import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { readDocumentBytes } from "../services/annotations";
import type { ParsedDocxDocument } from "../services/docxDocument";
import FlowDocumentFrame, { type FlowViewerHandle } from "./FlowDocumentFrame";
import type {
  DocumentViewerHandle,
  DocumentViewerProps,
} from "./documentViewerTypes";
import "./DocxViewer.css";

const DocxViewer = forwardRef<DocumentViewerHandle, DocumentViewerProps>(
  function DocxViewer(props, ref) {
    const {
      filePath,
      cachedBytes,
      onDocumentLoaded,
      initialState,
      ...frameProps
    } = props;
    const [parsed, setParsed] = useState<ParsedDocxDocument | null>(null);
    const [loadError, setLoadError] = useState("");
    const flowRef = useRef<FlowViewerHandle>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const stylesRef = useRef<HTMLDivElement>(null);
    useImperativeHandle(ref, () => ({
      goTo: (location) => flowRef.current?.goTo(location),
    }));

    useEffect(() => {
      let cancelled = false;
      setLoadError("");
      setParsed(null);
      const load = async () => {
        try {
          const bytes = cachedBytes ?? (await readDocumentBytes(filePath));
          if (!cachedBytes) onDocumentLoaded?.(filePath, bytes.slice());
          const { parseDocxDocument } =
            await import("../services/docxDocument");
          const result = await parseDocxDocument(bytes);
          if (!cancelled) setParsed(result);
        } catch (error) {
          if (!cancelled) setLoadError(String(error));
        }
      };
      void load();
      return () => {
        cancelled = true;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filePath]);

    useEffect(() => {
      if (!parsed || !contentRef.current || !stylesRef.current) return;
      contentRef.current.replaceChildren(
        ...Array.from(parsed.content.childNodes)
      );
      stylesRef.current.replaceChildren(
        ...Array.from(parsed.styles.childNodes)
      );
    }, [parsed]);

    if (loadError) return <div className="flow-load-error">{loadError}</div>;
    if (!parsed) return <div className="flow-loading">Loading…</div>;
    return (
      <FlowDocumentFrame
        {...frameProps}
        ref={flowRef}
        filePath={filePath}
        format="docx"
        model={parsed.model}
        initialState={initialState}
      >
        <div ref={stylesRef} hidden />
        <div
          ref={contentRef}
          className="docx-rendered-document"
          onClick={(event) => {
            const anchor = (event.target as HTMLElement).closest("a");
            if (!anchor) return;
            event.preventDefault();
            const href = anchor.getAttribute("href") ?? "";
            if (/^https?:\/\//i.test(href)) {
              void invoke("open_path", { path: href });
            } else if (href.startsWith("#")) {
              const id = decodeURIComponent(href.slice(1));
              const target = contentRef.current?.querySelector(
                `#${CSS.escape(id)}`
              );
              target?.scrollIntoView({ block: "start" });
            }
          }}
        />
      </FlowDocumentFrame>
    );
  }
);

export default DocxViewer;
