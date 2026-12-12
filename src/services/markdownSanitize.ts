import { defaultSchema, type Schema } from "hast-util-sanitize";
import type { Element, Root } from "hast";

const svgTagNames = [
  "svg",
  "g",
  "path",
  "circle",
  "rect",
  "line",
  "polyline",
  "polygon",
  "ellipse",
  "defs",
  "use",
  "symbol",
  "text",
  "tspan",
  "title",
];

const svgAttributes = [
  "xmlns",
  "viewBox",
  "width",
  "height",
  "fill",
  "stroke",
  "strokeWidth",
  "strokeLinecap",
  "strokeLinejoin",
  "d",
  "cx",
  "cy",
  "r",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "points",
  "rx",
  "ry",
  "transform",
  "opacity",
];

const svgTextAttributes = [
  "dx",
  "dy",
  "rotate",
  "textAnchor",
  "dominantBaseline",
  "alignmentBaseline",
  "baselineShift",
  "textLength",
  "lengthAdjust",
  "fontSize",
  "fontFamily",
  "fontStyle",
  "fontWeight",
  "letterSpacing",
  "wordSpacing",
  "writingMode",
  "direction",
];

export const markdownSanitizeSchema: Schema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), ...svgTagNames],
  attributes: {
    ...(defaultSchema.attributes ?? {}),
    "*": [...(defaultSchema.attributes?.["*"] ?? []), "className", "style"],
    a: [
      ...(defaultSchema.attributes?.a ?? []).filter((attribute) =>
        Array.isArray(attribute)
          ? attribute[0] !== "className"
          : attribute !== "className"
      ),
      "className",
      "dataCitationId",
      "dataCitationPage",
      "dataCitationPrintedPage",
      "dataCitationKind",
      "dataCitationReference",
      "dataCitationReferenceId",
    ],
    svg: [...(defaultSchema.attributes?.svg ?? []), ...svgAttributes],
    g: [...(defaultSchema.attributes?.g ?? []), ...svgAttributes],
    path: [...(defaultSchema.attributes?.path ?? []), ...svgAttributes],
    circle: [...(defaultSchema.attributes?.circle ?? []), ...svgAttributes],
    rect: [...(defaultSchema.attributes?.rect ?? []), ...svgAttributes],
    line: [...(defaultSchema.attributes?.line ?? []), ...svgAttributes],
    polyline: [...(defaultSchema.attributes?.polyline ?? []), ...svgAttributes],
    polygon: [...(defaultSchema.attributes?.polygon ?? []), ...svgAttributes],
    ellipse: [...(defaultSchema.attributes?.ellipse ?? []), ...svgAttributes],
    text: [
      ...(defaultSchema.attributes?.text ?? []),
      ...svgAttributes,
      ...svgTextAttributes,
    ],
    tspan: [
      ...(defaultSchema.attributes?.tspan ?? []),
      ...svgAttributes,
      ...svgTextAttributes,
    ],
  },
};

const svgStyleProperties = new Set([
  "alignment-baseline",
  "baseline-shift",
  "color",
  "direction",
  "display",
  "dominant-baseline",
  "fill",
  "fill-opacity",
  "fill-rule",
  "font",
  "font-family",
  "font-size",
  "font-size-adjust",
  "font-stretch",
  "font-style",
  "font-variant",
  "font-weight",
  "letter-spacing",
  "opacity",
  "stroke",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-opacity",
  "stroke-width",
  "text-anchor",
  "text-rendering",
  "transform",
  "transform-origin",
  "visibility",
  "white-space",
  "word-spacing",
  "writing-mode",
]);

function isSafeSvgStyleValue(value: string): boolean {
  if (/[\\<>]/.test(value)) return false;
  if (/(?:expression|javascript|vbscript|@import)/i.test(value)) return false;
  const urls = value.match(/url\s*\([^)]*\)/gi) ?? [];
  return urls.every((url) => /^url\(\s*["']?#[^\s)"']+["']?\s*\)$/i.test(url));
}

function sanitizeSvgStyle(style: string): string {
  return style
    .split(";")
    .map((declaration) => {
      const separator = declaration.indexOf(":");
      if (separator < 0) return "";
      const property = declaration.slice(0, separator).trim().toLowerCase();
      const value = declaration.slice(separator + 1).trim();
      if (!svgStyleProperties.has(property) || !isSafeSvgStyleValue(value)) {
        return "";
      }
      return `${property}:${value}`;
    })
    .filter(Boolean)
    .join(";");
}

// 本地文档只允许 SVG 内部的展示样式；其他 HTML 的 style 仍全部移除，
// 避免 position/z-index 或远程资源覆盖应用窗口、发起外联。
export function rehypeSanitizeSvgStyles() {
  return (tree: Root) => {
    const visit = (node: Root | Element, insideSvg: boolean) => {
      const svgElement =
        node.type === "element" && node.tagName.toLowerCase() === "svg";
      const withinSvg = insideSvg || svgElement;
      if (node.type === "element" && node.properties.style !== undefined) {
        const style = node.properties.style;
        const sanitized =
          withinSvg && typeof style === "string" ? sanitizeSvgStyle(style) : "";
        if (sanitized) node.properties.style = sanitized;
        else delete node.properties.style;
      }
      for (const child of node.children) {
        if (child.type === "element") visit(child, withinSvg);
      }
    };
    visit(tree, false);
  };
}
