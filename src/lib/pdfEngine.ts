import { pdfjsLib } from './pdfjsSetup';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { MAX_PAGE_PIXELS, scheduleRender } from './renderQueue';
import type { FontFamily, RGB, SourceFont, TextRun } from '../types';
import { classifyFontName, cleanFontName } from './fonts';

export type { PDFDocumentProxy, PDFPageProxy };

export async function loadPdf(data: ArrayBuffer): Promise<PDFDocumentProxy> {
  // fontExtraProperties keeps each embedded font's file + character maps, so edits can reuse it.
  const task = pdfjsLib.getDocument({ data, isEvalSupported: false, fontExtraProperties: true });
  return task.promise;
}

/** Paints one page into `target` at the given zoom and ABSOLUTE display rotation (the current
 * PageMeta.rotation, not relative to the PDF's own /Rotate), through the shared render queue.
 *
 * The page is rasterized offscreen and copied onto `target` in one step, so the old picture
 * stays visible until the new one is ready: no white flash while zooming. `maxScale` caps the
 * device pixel ratio (thumbnails don't need retina sharpness). */
export function paintPage(
  page: PDFPageProxy,
  target: HTMLCanvasElement,
  scale: number,
  rotation: 0 | 90 | 180 | 270,
  priority: number,
  maxScale = Infinity,
): { done: Promise<boolean>; cancel: () => void } {
  return scheduleRender({
    page,
    priority,
    paint: async (track, isCancelled) => {
      const viewport = page.getViewport({ scale, rotation });
      // Render at the screen's real pixel density (Windows scaling 125/150/175% + editor zoom often
      // needs more than 2x; capping it made the browser stretch the image = blur), limited by a
      // per-device pixel budget so slow machines don't paint huge bitmaps.
      const dpr = Math.min(window.devicePixelRatio || 1, maxScale);
      const outputScale = Math.min(dpr, Math.sqrt(MAX_PAGE_PIXELS / (viewport.width * viewport.height)));
      const off = document.createElement('canvas');
      off.width = Math.max(1, Math.round(viewport.width * outputScale));
      off.height = Math.max(1, Math.round(viewport.height * outputScale));
      const offCtx = off.getContext('2d', { alpha: false });
      if (!offCtx) throw new Error('Canvas 2D context unavailable');
      const sx = off.width / viewport.width;
      const sy = off.height / viewport.height;
      const task = page.render({
        canvasContext: offCtx,
        viewport,
        transform: sx !== 1 || sy !== 1 ? [sx, 0, 0, sy, 0, 0] : undefined,
      });
      track(task);
      await task.promise;
      if (isCancelled()) {
        off.width = off.height = 0;
        return;
      }

      if (target.width !== off.width || target.height !== off.height) {
        target.width = off.width;
        target.height = off.height;
      }
      target.getContext('2d', { alpha: false })?.drawImage(off, 0, 0);
      // Display size == exactly canvas pixels / dpr, so no resampling (unless the budget capped it).
      const limited = outputScale < dpr;
      target.style.width = `${limited ? viewport.width : off.width / dpr}px`;
      target.style.height = `${limited ? viewport.height : off.height / dpr}px`;
      off.width = off.height = 0; // free the bitmap now rather than at the next GC
    },
  });
}

interface PdfJsFontInfo {
  name?: string;
  bold?: boolean;
  black?: boolean;
  italic?: boolean;
}

/** Real font name + style for a pdf.js font id. Fonts are in `commonObjs` once the page has been
 * rendered (PageCanvas renders before extracting text); fall back to the generic CSS family. */
function fontInfoFor(page: PDFPageProxy, fontId: string, cssFamily: string) {
  let info: PdfJsFontInfo = {};
  try {
    if (page.commonObjs.has(fontId)) info = page.commonObjs.get(fontId) as PdfJsFontInfo;
  } catch {
    /* not loaded */
  }
  const name = cleanFontName(info.name ?? '');
  const { family, bold, italic } = classifyFontName(name || cssFamily, { ...info, cssFamily });
  return { name, family, bold, italic };
}

interface RunAccumulator {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: FontFamily;
  bold: boolean;
  italic: boolean;
  sourceFontName: string;
  sourceFontId: string;
  endX: number;
}

/** Extracts editable text runs from a page, merging adjacent glyph fragments (words) that share
 * formatting and sit on the same baseline into single editable runs (roughly: sentences/phrases). */
const textRunCache = new WeakMap<PDFPageProxy, Map<string, Promise<TextRun[]>>>();

/** Text runs of a page, computed once per (page, id) -- they're in PDF units, so zooming never
 * needs them again. */
export function extractTextRuns(page: PDFPageProxy, pageIndex: number, pageId: string): Promise<TextRun[]> {
  let byId = textRunCache.get(page);
  if (!byId) textRunCache.set(page, (byId = new Map()));
  const key = `${pageIndex}:${pageId}`;
  let p = byId.get(key);
  if (!p) {
    p = computeTextRuns(page, pageIndex, pageId);
    p.catch(() => byId!.delete(key));
    byId.set(key, p);
  }
  return p;
}

async function computeTextRuns(page: PDFPageProxy, pageIndex: number, pageId: string): Promise<TextRun[]> {
  const content = await page.getTextContent();
  const styles = content.styles as Record<string, { fontFamily: string }>;
  const runs: TextRun[] = [];
  let current: RunAccumulator | null = null;

  const flush = () => {
    if (current && current.str.trim().length > 0) {
      runs.push({
        id: `${pageId}-${runs.length}`,
        pageIndex,
        pageId,
        str: current.str,
        x: current.x,
        y: current.y,
        width: current.width,
        height: current.height,
        fontSize: current.fontSize,
        fontFamily: current.fontFamily,
        bold: current.bold,
        italic: current.italic,
        color: { r: 0, g: 0, b: 0 },
        sourceFontName: current.sourceFontName,
        sourceFontId: current.sourceFontId,
      });
    }
    current = null;
  };

  for (const raw of content.items as unknown[]) {
    const item = raw as {
      str?: string;
      transform: number[];
      width: number;
      height: number;
      fontName: string;
      hasEOL?: boolean;
    };
    if (typeof item.str !== 'string') continue;
    if (item.str.length === 0) {
      if (item.hasEOL) flush();
      continue;
    }

    const style = styles[item.fontName];
    const { name: sourceFontName, family, bold, italic } = fontInfoFor(page, item.fontName, style?.fontFamily ?? '');
    const fontSize =
      Math.hypot(item.transform[2], item.transform[3]) ||
      Math.hypot(item.transform[0], item.transform[1]) ||
      1;
    const x = item.transform[4];
    const y = item.transform[5];

    const gap = current ? x - current.endX : 0;
    const sameRun =
      current !== null &&
      current.sourceFontId === item.fontName &&
      current.fontFamily === family &&
      current.bold === bold &&
      current.italic === italic &&
      Math.abs(current.fontSize - fontSize) < 0.5 &&
      Math.abs(current.y - y) < Math.max(1, fontSize * 0.35) &&
      gap < Math.max(2, fontSize * 0.6) &&
      gap > -Math.max(2, fontSize * 0.6);

    if (sameRun && current) {
      current.str += item.str;
      current.width = x + item.width - current.x;
      current.height = Math.max(current.height, item.height || fontSize);
      current.endX = x + item.width;
    } else {
      flush();
      current = {
        str: item.str,
        x,
        y,
        width: item.width,
        height: item.height || fontSize,
        fontSize,
        fontFamily: family,
        bold,
        italic,
        sourceFontName,
        sourceFontId: item.fontName,
        endX: x + item.width,
      };
    }
    if (item.hasEOL) flush();
  }
  flush();
  return runs;
}

/** Text + background color of a line, read from a high-resolution render of just that area.
 * At screen zoom a 10-14pt glyph stem is 1-2px wide, so no pixel shows the true ink color
 * (black comes out gray or tinted); at ~120px per em the stems are solid. */
export async function sampleRunColors(
  page: PDFPageProxy,
  rect: { x: number; y: number; width: number; height: number },
): Promise<{ text: RGB; background: RGB }> {
  const fallback = { text: { r: 0, g: 0, b: 0 }, background: { r: 255, g: 255, b: 255 } };
  try {
    const scale = Math.min(16, Math.max(2, 140 / Math.max(rect.height, 1)));
    const base = page.getViewport({ scale, rotation: 0 });
    const [x1, y1, x2, y2] = base.convertToViewportRectangle([rect.x, rect.y, rect.x + rect.width, rect.y + rect.height]);
    const left = Math.floor(Math.min(x1, x2));
    const top = Math.floor(Math.min(y1, y2));
    const w = Math.max(1, Math.min(4000, Math.ceil(Math.abs(x2 - x1))));
    const h = Math.max(1, Math.min(4000, Math.ceil(Math.abs(y2 - y1))));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    if (!ctx) return fallback;
    const viewport = page.getViewport({ scale, rotation: 0, offsetX: -left, offsetY: -top });
    await page.render({ canvasContext: ctx, viewport }).promise;
    return analyzeColors(ctx.getImageData(0, 0, w, h)) ?? fallback;
  } catch {
    return fallback;
  }
}

/** Background = most common border color; text = median of the pixels farthest from it. */
function analyzeColors(data: ImageData): { text: RGB; background: RGB } | null {
  const { width: w, height: h } = data;
  if (w < 2 || h < 2) return null;
  const px = (x: number, y: number): RGB => {
    const i = (y * w + x) * 4;
    return { r: data.data[i], g: data.data[i + 1], b: data.data[i + 2] };
  };
  const counts = new Map<number, { c: RGB; n: number }>();
  const addBorder = (x: number, y: number) => {
    const c = px(x, y);
    const key = ((c.r >> 2) << 12) | ((c.g >> 2) << 6) | (c.b >> 2);
    const e = counts.get(key);
    if (e) e.n++;
    else counts.set(key, { c, n: 1 });
  };
  for (let x = 0; x < w; x++) {
    addBorder(x, 0);
    addBorder(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    addBorder(0, y);
    addBorder(w - 1, y);
  }
  let bg: RGB = { r: 255, g: 255, b: 255 };
  let best = 0;
  for (const { c, n } of counts.values()) {
    if (n > best) {
      best = n;
      bg = c;
    }
  }
  const dist = (c: RGB) => Math.abs(c.r - bg.r) + Math.abs(c.g - bg.g) + Math.abs(c.b - bg.b);
  const stride = Math.max(1, Math.floor(Math.sqrt((w * h) / 40000)));
  const ink: { c: RGB; d: number }[] = [];
  let maxD = 0;
  for (let y = 0; y < h; y += stride) {
    for (let x = 0; x < w; x += stride) {
      const c = px(x, y);
      const d = dist(c);
      if (d > 60) {
        ink.push({ c, d });
        if (d > maxD) maxD = d;
      }
    }
  }
  // Solid stem pixels: within 15% of the strongest contrast. Median per channel.
  const core = ink.filter((p) => p.d >= maxD * 0.85).map((p) => p.c);
  if (core.length === 0) return { text: { r: 0, g: 0, b: 0 }, background: bg };
  const med = (k: keyof RGB) => {
    const v = core.map((c) => c[k]).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  };
  return { text: { r: med('r'), g: med('g'), b: med('b') }, background: bg };
}

interface PdfJsFontExtra {
  name?: string;
  loadedName?: string;
  data?: Uint8Array | null;
  isType3Font?: boolean;
  missingFile?: boolean;
  cssFontInfo?: { fontFamily: string } | null;
  toFontChar?: (number | undefined)[];
  toUnicode?: { _map?: (string | undefined)[]; firstChar?: number; lastChar?: number };
}

const isPrivateUse = (u: string) => {
  const c = u.codePointAt(0) ?? 0;
  return (c >= 0xe000 && c <= 0xf8ff) || c >= 0xf0000;
};

/** The PDF's own font for a text run, ready to reuse — or null if it can't be (Type3 fonts,
 * fonts that weren't embedded, not loaded yet). */
export function getSourceFont(page: PDFPageProxy, fontId: string): SourceFont | null {
  let f: PdfJsFontExtra;
  try {
    if (!page.commonObjs.has(fontId)) return null;
    f = page.commonObjs.get(fontId) as PdfJsFontExtra;
  } catch {
    return null;
  }
  if (!f || !f.data || f.isType3Font || f.missingFile || !f.toFontChar) return null;
  const chars = new Set<string>();
  const tu = f.toUnicode;
  f.toFontChar.forEach((fontChar, code) => {
    if (fontChar === undefined) return;
    let u: string | undefined;
    if (tu?._map) u = tu._map[code];
    else if (tu && typeof tu.firstChar === 'number') u = String.fromCodePoint(code);
    if (u && [...u].length === 1 && !isPrivateUse(u)) chars.add(u);
  });
  if (chars.size === 0) return null;
  return {
    key: fontId,
    cssFamily: f.cssFontInfo?.fontFamily ?? f.loadedName ?? fontId,
    name: cleanFontName(f.name ?? fontId),
    data: f.data,
    chars: Array.from(chars).join(''),
  };
}

export function rgbToCss(c: RGB): string {
  return `rgb(${c.r}, ${c.g}, ${c.b})`;
}
