import { defaultSchema, type Schema } from "hast-util-sanitize";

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
      "fontSize",
      "fontFamily",
    ],
    tspan: [...(defaultSchema.attributes?.tspan ?? []), ...svgAttributes],
  },
};

// 本地文档是不可信输入：AI 回答渲染为兼容公式保留 style，文档阅读器则必须
// 阻止原始 HTML 通过 position/z-index 等样式覆盖整个应用窗口。
export const markdownDocumentSanitizeSchema: Schema = {
  ...markdownSanitizeSchema,
  attributes: {
    ...markdownSanitizeSchema.attributes,
    "*": (markdownSanitizeSchema.attributes?.["*"] ?? []).filter(
      (attribute) => attribute !== "style"
    ),
  },
};
