export type ToolId = 'select' | 'editText' | 'addText' | 'addImage' | 'annotate';

/** Standard PDF fonts (Helvetica/TimesRoman/Courier) plus bundled metric-compatible look-alikes
 * of the fonts most real documents use, so replacement text matches the original exactly. */
export type FontFamily =
  | 'Arial'
  | 'TimesNewRoman'
  | 'CourierNew'
  | 'Calibri'
  | 'Cambria'
  | 'Helvetica'
  | 'TimesRoman'
  | 'Courier';

export interface RGB {
  r: number;
  g: number;
  b: number;
}

/** A run of text as extracted from the PDF's content stream via pdf.js. */
export interface TextRun {
  id: string;
  pageIndex: number;
  pageId: string;
  str: string;
  /** Baseline start (x, y) and advance width, in PDF user-space units (origin bottom-left). */
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: FontFamily;
  bold: boolean;
  italic: boolean;
  color: RGB;
  /** Font name as stored in the PDF, e.g. "ArialMT" (subset prefix removed). */
  sourceFontName: string;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** An edit applied to an existing text run: covers the original glyphs and draws replacement text. */
export interface TextEdit {
  id: string;
  /** Stable PageMeta.id this edit belongs to (survives reordering). */
  pageId: string;
  runId: string;
  /** Baseline start of the replacement text, PDF user space. Starts at the original's baseline. */
  x: number;
  y: number;
  /** Area painted with `coverColor` to hide the original glyphs. Stays put if the text is moved. */
  cover: Rect;
  fontSize: number;
  fontFamily: FontFamily;
  bold: boolean;
  italic: boolean;
  color: RGB;
  coverColor: RGB;
  text: string;
}

/** A brand-new text box added anywhere on the page. */
export interface AddedText {
  id: string;
  pageId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: FontFamily;
  bold: boolean;
  italic: boolean;
  color: RGB;
  text: string;
}

/** A brand-new image placed anywhere on the page. */
export interface AddedImage {
  id: string;
  pageId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  bytes: Uint8Array;
  mime: 'image/png' | 'image/jpeg';
}

export type AnnotationKind = 'highlight' | 'rect' | 'freehand';

export interface Annotation {
  id: string;
  pageId: string;
  kind: AnnotationKind;
  color: RGB;
  opacity: number;
  /** rect: x,y,width,height in PDF space. highlight: same, drawn under text. freehand: points list. */
  x: number;
  y: number;
  width: number;
  height: number;
  points?: { x: number; y: number }[];
  strokeWidth?: number;
}

export interface PageMeta {
  /** Stable id, independent of current order. */
  id: string;
  /** Index into the ORIGINAL source document (or -1 for a blank inserted page). */
  sourceIndex: number;
  /** Absolute /Rotate value to write on export. */
  rotation: 0 | 90 | 180 | 270;
  width: number;
  height: number;
}

export interface DocumentEdits {
  textEdits: Record<string, TextEdit>;
  addedTexts: Record<string, AddedText>;
  addedImages: Record<string, AddedImage>;
  annotations: Record<string, Annotation>;
}

export interface HistorySnapshot {
  pages: PageMeta[];
  edits: DocumentEdits;
}
