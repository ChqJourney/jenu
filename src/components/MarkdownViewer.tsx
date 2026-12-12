import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkFrontmatter from "remark-frontmatter";
import rehypeKatex from "rehype-katex";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import { invoke } from "@tauri-apps/api/core";
import "katex/dist/katex.min.css";
import {
  decodeMarkdownBytes,
  markdownBlockId,
  parseMarkdownDocument,
  type MarkdownDocumentModel,
} from "../services/markdownDocument";
import {
  readDocumentBytes,
  readDocumentResource,
} from "../services/annotations";
import {
  markdownSanitizeSchema,
  rehypeSanitizeSvgStyles,
} from "../services/markdownSanitize";
import FlowDocumentFrame, { type FlowViewerHandle } from "./FlowDocumentFrame";
import type {
  DocumentViewerHandle,
  DocumentViewerProps,
} from "./documentViewerTypes";
import { useTranslation } from "react-i18next";

function MarkdownImage({
  src,
  alt,
  filePath,
}: {
  src?: string;
  alt?: string;
  filePath: string;
}) {
  const { t } = useTranslation();
  const [objectUrl, setObjectUrl] = useState<string>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (
      !src ||
      /^(?:https?:)?\/\//i.test(src) ||
      /^[a-z][a-z\d+.-]*:/i.test(src)
    ) {
      setFailed(true);
      return;
    }
    let cancelled = false;
    let url: string | undefined;
    setFailed(false);
    const resourcePath = decodeURIComponent(src.split("#")[0].split("?")[0]);
    readDocumentResource(filePath, resourcePath)
      .then((bytes) => {
        if (cancelled) return;
        const copy = bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength
        ) as ArrayBuffer;
        url = URL.createObjectURL(new Blob([copy]));
        setObjectUrl(url);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
      setObjectUrl(undefined);
    };
  }, [filePath, src]);

  if (failed)
    return (
      <span className="markdown-resource-error">
        {t("document.imageFailed")}: {alt || src}
      </span>
    );
  if (!objectUrl) return <span>{alt || ""}</span>;
  return <img src={objectUrl} alt={alt ?? ""} />;
}

function textFromChildren(children: React.ReactNode): string {
  if (typeof children === "string" || typeof children === "number") {
    return String(children);
  }
  if (Array.isArray(children)) return children.map(textFromChildren).join("");
  if (children && typeof children === "object" && "props" in children) {
    return textFromChildren(
      (children.props as { children?: React.ReactNode }).children
    );
  }
  return "";
}

function slugify(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase()
    .replace(/[^\p{Letter}\p{Number}\-_ ]/gu, "")
    .replace(/\s+/g, "-");
}

const MarkdownViewer = forwardRef<DocumentViewerHandle, DocumentViewerProps>(
  function MarkdownViewer(props, ref) {
    const { t } = useTranslation();
    const {
      filePath,
      cachedBytes,
      onDocumentLoaded,
      initialState,
      ...frameProps
    } = props;
    const [source, setSource] = useState("");
    const [model, setModel] = useState<MarkdownDocumentModel | null>(null);
    const [loadError, setLoadError] = useState("");
    const flowRef = useRef<FlowViewerHandle>(null);
    useImperativeHandle(ref, () => ({
      goTo: (location) => flowRef.current?.goTo(location),
    }));

    useEffect(() => {
      let cancelled = false;
      setLoadError("");
      setModel(null);
      const load = async () => {
        try {
          const bytes = cachedBytes ?? (await readDocumentBytes(filePath));
          if (!cachedBytes) onDocumentLoaded?.(filePath, bytes.slice());
          const text = decodeMarkdownBytes(bytes);
          if (cancelled) return;
          setSource(text);
          setModel(parseMarkdownDocument(text));
        } catch (error) {
          if (!cancelled) setLoadError(String(error));
        }
      };
      void load();
      return () => {
        cancelled = true;
      };
      // A viewer instance belongs to one tab/file, matching the PDF loader lifecycle.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filePath]);

    const blockMap = useMemo(
      () => new Map(model?.blocks.map((block) => [block.id, block]) ?? []),
      [model]
    );

    const components = useMemo<Components>(() => {
      const blockProps = (node: unknown) => {
        const typed = node as Parameters<typeof markdownBlockId>[0];
        const id = markdownBlockId(typed);
        const block = blockMap.get(id);
        return block
          ? {
              "data-block-id": id,
              "data-block-index": block.index,
              "data-section": block.section,
            }
          : {};
      };
      const heading = (level: number) => {
        const Heading = `h${level}` as keyof React.JSX.IntrinsicElements;
        return ({ node, children, ...props }: any) => (
          <Heading
            {...props}
            {...blockProps(node)}
            data-anchor={slugify(textFromChildren(children))}
          >
            {children}
          </Heading>
        );
      };
      return {
        h1: heading(1),
        h2: heading(2),
        h3: heading(3),
        h4: heading(4),
        h5: heading(5),
        h6: heading(6),
        p: ({ node, children, ...props }) => (
          <p {...props} {...blockProps(node)}>
            {children}
          </p>
        ),
        li: ({ node, children, ...props }) => (
          <li {...props} {...blockProps(node)}>
            {children}
          </li>
        ),
        table: ({ node, children, ...props }) => (
          <table {...props} {...blockProps(node)}>
            {children}
          </table>
        ),
        pre: ({ node, children, ...props }) => (
          <pre {...props} {...blockProps(node)}>
            {children}
          </pre>
        ),
        blockquote: ({ node, children, ...props }) => (
          <blockquote {...props} {...blockProps(node)}>
            {children}
          </blockquote>
        ),
        img: ({ src, alt }) => (
          <MarkdownImage src={src} alt={alt} filePath={filePath} />
        ),
        a: ({ href, children, ...props }) => (
          <a
            {...props}
            href={href}
            onClick={(event) => {
              event.preventDefault();
              if (!href) return;
              if (href.startsWith("#")) {
                const anchor = decodeURIComponent(href.slice(1));
                const viewer = event.currentTarget.closest(".flow-viewer");
                const target = Array.from(
                  viewer?.querySelectorAll<HTMLElement>("[data-anchor]") ?? []
                ).find((element) => element.dataset.anchor === anchor);
                target?.scrollIntoView({ block: "start" });
              } else if (/^https?:\/\//i.test(href)) {
                void invoke("open_path", { path: href });
              }
            }}
          >
            {children}
          </a>
        ),
      };
    }, [blockMap, filePath]);

    if (loadError) {
      return <div className="flow-load-error">{loadError}</div>;
    }
    if (!model) {
      return <div className="flow-loading">Loading…</div>;
    }
    return (
      <FlowDocumentFrame
        {...frameProps}
        ref={flowRef}
        filePath={filePath}
        format="markdown"
        model={model}
        initialState={initialState}
      >
        {model.frontMatter !== undefined && (
          <details className="markdown-front-matter">
            <summary>{t("document.frontMatter")}</summary>
            <pre>{model.frontMatter}</pre>
          </details>
        )}
        <ReactMarkdown
          remarkPlugins={[remarkFrontmatter, remarkGfm, remarkMath]}
          rehypePlugins={[
            rehypeRaw,
            rehypeSanitizeSvgStyles,
            [rehypeSanitize, markdownSanitizeSchema],
            rehypeKatex,
          ]}
          components={components}
        >
          {source}
        </ReactMarkdown>
      </FlowDocumentFrame>
    );
  }
);

export default MarkdownViewer;
