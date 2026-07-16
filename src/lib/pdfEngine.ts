import { pdfjsLib } from './pdfjsSetup';
import type { PDFDocumentProxy, PDFPageProxy, PageViewport } from 'pdfjs-dist';
import type { FontFamily, RGB, TextRun } from '../types';

export type { PDFDocumentProxy, PDFPageProxy };

export async function loadPdf(data: ArrayBuffer): Promise<PDFDocumentProxy> {
  const task = pdfjsLib.getDocument({ data, isEvalSupported: false });
  return task.promise;
}

/** Renders one page onto a canvas at the given zoom scale and ABSOLUTE display rotation
 * (the current PageMeta.rotation, not relative to the PDF's own /Rotate). Returns the viewport used. */
export async function renderPageToCanvas(
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  scale: number,
  rotation: 0 | 90 | 180 | 270 = 0,
): Promise<PageViewport> {
  const viewport = page.getViewport({ scale, rotation });
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const outputScale = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.floor(viewport.width * outputScale));
  canvas.height = Math.max(1, Math.floor(viewport.height * outputScale));
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;

  const transform = outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined;
  const renderTask = page.render({ canvasContext: ctx, viewport, transform });
  await renderTask.promise;
  return viewport;
}

function classifyFont(fontFamily: string): { family: FontFamily; bold: boolean; italic: boolean } {
  const f = (fontFamily || '').toLowerCase();
  const bold = /bold|black|heavy/.test(f);
  const italic = /italic|oblique/.test(f);
  let family: FontFamily = 'Helvetica';
  if (/courier|mono|consolas/.test(f)) family = 'Courier';
  else if (/times|georgia|garamond|cambria|minion|palatino/.test(f) || (/serif/.test(f) && !/sans/.test(f))) family = 'TimesRoman';
  return { family, bold, italic };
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
  endX: number;
}

/** Extracts editable text runs from a page, merging adjacent glyph fragments (words) that share
 * formatting and sit on the same baseline into single editable runs (roughly: sentences/phrases). */
export async function extractTextRuns(page: PDFPageProxy, pageIndex: number, pageId: string): Promise<TextRun[]> {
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
    const { family, bold, italic } = classifyFont(style?.fontFamily ?? '');
    const fontSize =
      Math.hypot(item.transform[2], item.transform[3]) ||
      Math.hypot(item.transform[0], item.transform[1]) ||
      1;
    const x = item.transform[4];
    const y = item.transform[5];

    const gap = current ? x - current.endX : 0;
    const sameRun =
      current !== null &&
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
        endX: x + item.width,
      };
    }
    if (item.hasEOL) flush();
  }
  flush();
  return runs;
}

/** Best-effort text color guess by sampling rendered pixels under a CSS-space rectangle
 * (as produced by `PageFrame.toCssRect`). */
export function sampleRunColor(
  canvas: HTMLCanvasElement,
  cssRect: { left: number; top: number; width: number; height: number },
): RGB {
  const ctx = canvas.getContext('2d');
  if (!ctx) return { r: 0, g: 0, b: 0 };

  const vx1 = cssRect.left;
  const vy1 = cssRect.top;
  const vx2 = cssRect.left + cssRect.width;
  const vy2 = cssRect.top + cssRect.height;
  const cssWidth = parseFloat(canvas.style.width || `${canvas.width}`) || canvas.width;
  const outputScale = canvas.width / cssWidth;

  const left = Math.max(0, Math.floor(Math.min(vx1, vx2) * outputScale));
  const top = Math.max(0, Math.floor(Math.min(vy1, vy2) * outputScale));
  const right = Math.min(canvas.width, Math.ceil(Math.max(vx1, vx2) * outputScale));
  const bottom = Math.min(canvas.height, Math.ceil(Math.max(vy1, vy2) * outputScale));
  const w = right - left;
  const h = bottom - top;
  if (w <= 0 || h <= 0) return { r: 0, g: 0, b: 0 };

  let data: ImageData;
  try {
    data = ctx.getImageData(left, top, w, h);
  } catch {
    return { r: 0, g: 0, b: 0 };
  }

  const bg = { r: 255, g: 255, b: 255 };
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;
  const stride = Math.max(1, Math.floor(Math.max(w, h) / 40));
  for (let py = 0; py < h; py += stride) {
    for (let px = 0; px < w; px += stride) {
      const i = (py * w + px) * 4;
      const r = data.data[i];
      const g = data.data[i + 1];
      const b = data.data[i + 2];
      const dist = Math.abs(r - bg.r) + Math.abs(g - bg.g) + Math.abs(b - bg.b);
      if (dist > 90) {
        sumR += r;
        sumG += g;
        sumB += b;
        count++;
      }
    }
  }
  if (count === 0) return { r: 0, g: 0, b: 0 };
  return {
    r: Math.round(sumR / count),
    g: Math.round(sumG / count),
    b: Math.round(sumB / count),
  };
}

export function rgbToCss(c: RGB): string {
  return `rgb(${c.r}, ${c.g}, ${c.b})`;
}
