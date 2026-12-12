import {
  forwardRef,
  lazy,
  Suspense,
  useCallback,
  useImperativeHandle,
  useRef,
} from "react";
import PdfViewer, { type PdfViewerHandle } from "./PdfViewer";
import {
  detectDocumentFormat,
  pdfLocation,
  type DocumentLocation,
} from "../services/documents";
import type {
  DocumentViewerHandle,
  DocumentViewerProps,
} from "./documentViewerTypes";

const MarkdownViewer = lazy(() => import("./MarkdownViewer"));
const DocxViewer = lazy(() => import("./DocxViewer"));

const DocumentViewer = forwardRef<DocumentViewerHandle, DocumentViewerProps>(
  function DocumentViewer(props, ref) {
    const {
      format: explicitFormat,
      filePath,
      onSelection,
      onDocumentLoaded,
      ...rest
    } = props;
    const format = explicitFormat ?? detectDocumentFormat(filePath) ?? "pdf";
    const pdfRef = useRef<PdfViewerHandle>(null);
    const flowRef = useRef<DocumentViewerHandle>(null);
    useImperativeHandle(ref, () => ({
      goTo(location: DocumentLocation) {
        if (location.kind === "pdf") {
          pdfRef.current?.goToPage(location.page, location.pdfY);
        } else {
          flowRef.current?.goTo(location);
        }
      },
    }));

    const handlePdfSelection = useCallback(
      (
        tabId: string,
        text: string,
        page: number,
        position: {
          x: number;
          y: number;
          pdfX: number;
          pdfY: number;
          width?: number;
          height?: number;
        }
      ) => {
        onSelection?.(tabId, {
          text,
          x: position.x,
          y: position.y,
          page,
          pdfX: position.pdfX,
          pdfY: position.pdfY,
          width: position.width,
          height: position.height,
          format: "pdf",
          location: pdfLocation(
            page,
            position.pdfX,
            position.pdfY,
            position.width,
            position.height
          ),
        });
      },
      [onSelection]
    );

    if (format === "markdown" || format === "docx") {
      const Viewer = format === "markdown" ? MarkdownViewer : DocxViewer;
      return (
        <Suspense fallback={<div className="flow-loading">Loading…</div>}>
          <Viewer
            {...rest}
            ref={flowRef}
            filePath={filePath}
            format={format}
            onSelection={onSelection}
            onDocumentLoaded={onDocumentLoaded}
          />
        </Suspense>
      );
    }

    return (
      <PdfViewer
        {...rest}
        ref={pdfRef}
        filePath={filePath}
        onPdfLoaded={onDocumentLoaded}
        onSelection={handlePdfSelection}
      />
    );
  }
);

export default DocumentViewer;
export type { DocumentViewerHandle, DocumentViewerProps };
