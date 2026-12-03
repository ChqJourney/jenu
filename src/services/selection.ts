import {
  pdfLocation,
  type DocumentLocation,
  type DocumentFormat,
} from "./documents";

export interface SelectionState {
  text: string;
  x: number;
  y: number;
  /** 原文位置；旧 PDF 数据可省略并由 page/pdfX/pdfY 推导。 */
  location?: DocumentLocation;
  format?: DocumentFormat;
  /** @deprecated PDF 兼容字段，新代码请读取 location。 */
  page?: number;
  /** @deprecated PDF 兼容字段，新代码请读取 location。 */
  pdfX?: number;
  /** @deprecated PDF 兼容字段，新代码请读取 location。 */
  pdfY?: number;
  width?: number;
  height?: number;
}

export function getSelectionLocation(
  selection: SelectionState
): DocumentLocation {
  return (
    selection.location ??
    pdfLocation(
      selection.page ?? 1,
      selection.pdfX ?? 0,
      selection.pdfY ?? 0,
      selection.width,
      selection.height
    )
  );
}

export function getSelectionFormat(selection: SelectionState): DocumentFormat {
  return selection.format ?? "pdf";
}
