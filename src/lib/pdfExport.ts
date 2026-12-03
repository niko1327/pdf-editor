import { LineCapStyle, PDFDocument, rgb, degrees, PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type { DocumentEdits, PageMeta, RGB as RGBType, SourceFont } from '../types';
import { TextDrawer } from './textDraw';
import { removeTextInRects } from './removeText';

export interface ExportInput {
  originalBytes: ArrayBuffer;
  pages: PageMeta[];
  edits: DocumentEdits;
  /** The PDF's own fonts, reused by text edits (store.sourceFonts). */
  sourceFonts?: Record<string, SourceFont>;
}

const toColor = (c: RGBType) => rgb(c.r / 255, c.g / 255, c.b / 255);

function groupBy<T extends { pageId: string }>(items: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const list = map.get(item.pageId);
    if (list) list.push(item);
    else map.set(item.pageId, [item]);
  }
  return map;
}

/** `replaced` (optional) collects characters no available font could draw; they become "?". */
export async function buildExportedPdf(
  { originalBytes, pages, edits, sourceFonts = {} }: ExportInput,
  replaced: Set<string> = new Set(),
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(originalBytes);
  const outDoc = await PDFDocument.create();
  outDoc.registerFontkit(fontkit);

  const drawer = new TextDrawer(outDoc, replaced);

  const textEditsByPage = groupBy(Object.values(edits.textEdits));
  const addedTextsByPage = groupBy(Object.values(edits.addedTexts));
  const addedImagesByPage = groupBy(Object.values(edits.addedImages));
  const annotationsByPage = groupBy(Object.values(edits.annotations));

  const imageCache = new Map<string, Awaited<ReturnType<typeof outDoc.embedPng>>>();

  for (const meta of pages) {
    let page: PDFPage;
    if (meta.sourceIndex >= 0) {
      const [copied] = await outDoc.copyPages(srcDoc, [meta.sourceIndex]);
      page = outDoc.addPage(copied);
    } else {
      page = outDoc.addPage([meta.width, meta.height]);
    }
    page.setRotation(degrees(meta.rotation));

    // Really delete the original glyphs of edited lines (the cover drawn below still hides
    // anything that couldn't be removed, e.g. text inside a form XObject).
    if (meta.sourceIndex >= 0) {
      const covers = (textEditsByPage.get(meta.id) ?? []).map((e) => e.cover);
      try {
        removeTextInRects(outDoc, page, covers);
      } catch (err) {
        console.warn('Could not remove original text; it stays covered.', err);
      }
    }

    const annotations = annotationsByPage.get(meta.id) ?? [];
    for (const a of annotations) {
      if (a.kind === 'freehand' && a.points && a.points.length > 1) {
        // One stroked path with round caps (like the screen), instead of hundreds of separate
        // line objects with gaps at the joints. drawSvgPath flips y, so feed it -y.
        const d = a.points.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${-p.y}`).join(' ');
        page.drawSvgPath(d, {
          x: 0,
          y: 0,
          borderColor: toColor(a.color),
          borderWidth: a.strokeWidth ?? 2,
          borderOpacity: a.opacity,
          borderLineCap: LineCapStyle.Round,
        });
      } else if (a.kind === 'highlight') {
        page.drawRectangle({
          x: a.x,
          y: a.y,
          width: a.width,
          height: a.height,
          color: toColor(a.color),
          opacity: a.opacity,
        });
      } else if (a.kind === 'rect') {
        page.drawRectangle({
          x: a.x,
          y: a.y,
          width: a.width,
          height: a.height,
          borderColor: toColor(a.color),
          borderWidth: a.strokeWidth ?? 2,
          opacity: a.opacity,
        });
      }
    }

    const textEdits = textEditsByPage.get(meta.id) ?? [];
    for (const edit of textEdits) {
      page.drawRectangle({ ...edit.cover, color: toColor(edit.coverColor) });
      if (edit.text.length > 0) {
        await drawer.drawLine(page, edit.text, {
          x: edit.x,
          y: edit.y,
          size: edit.fontSize,
          family: edit.fontFamily,
          bold: edit.bold,
          italic: edit.italic,
          color: toColor(edit.color),
          source: edit.useSourceFont && edit.sourceFontKey ? sourceFonts[edit.sourceFontKey] : undefined,
        });
      }
    }

    const addedTexts = addedTextsByPage.get(meta.id) ?? [];
    for (const t of addedTexts) {
      if (t.text.length === 0) continue;
      let cursorY = t.y + t.height - t.fontSize;
      for (const line of t.text.split(/\r?\n/)) {
        await drawer.drawLine(page, line, {
          x: t.x,
          y: cursorY,
          size: t.fontSize,
          family: t.fontFamily,
          bold: t.bold,
          italic: t.italic,
          color: toColor(t.color),
        });
        cursorY -= t.fontSize * 1.2;
      }
    }

    const addedImages = addedImagesByPage.get(meta.id) ?? [];
    for (const img of addedImages) {
      let embedded = imageCache.get(img.id);
      if (!embedded) {
        embedded = img.mime === 'image/png' ? await outDoc.embedPng(img.bytes) : await outDoc.embedJpg(img.bytes);
        imageCache.set(img.id, embedded);
      }
      page.drawImage(embedded, { x: img.x, y: img.y, width: img.width, height: img.height });
    }
  }

  return outDoc.save();
}
