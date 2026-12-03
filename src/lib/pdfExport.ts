import { PDFDocument, StandardFonts, rgb, degrees, PDFFont, PDFPage } from 'pdf-lib';
import type { DocumentEdits, FontFamily, PageMeta, RGB as RGBType } from '../types';
import { standardFontFor } from './fonts';
import { coverRectFor } from './textBox';
import fontkit from '@pdf-lib/fontkit';
import { isAllWinAnsi, REPLACEMENT_CHAR } from './winAnsi';
import { loadUnicodeFont } from './unicodeFonts';

export interface ExportInput {
  originalBytes: ArrayBuffer;
  pages: PageMeta[];
  edits: DocumentEdits;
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
  { originalBytes, pages, edits }: ExportInput,
  replaced: Set<string> = new Set(),
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(originalBytes);
  const outDoc = await PDFDocument.create();
  outDoc.registerFontkit(fontkit);

  const fontCache = new Map<StandardFonts, PDFFont>();
  const getFont = async (family: FontFamily, bold: boolean, italic: boolean) => {
    const std = standardFontFor(family, bold, italic);
    let font = fontCache.get(std);
    if (!font) {
      font = await outDoc.embedFont(std);
      fontCache.set(std, font);
    }
    return font;
  };

  const unicodeCache = new Map<string, { font: PDFFont; chars: Set<number> }>();
  /** Standard font when it can draw the text (matches typical PDFs best); otherwise the
   * bundled Unicode font for the same family/style, with any still-missing glyphs as "?". */
  const fontForText = async (family: FontFamily, bold: boolean, italic: boolean, text: string) => {
    if (isAllWinAnsi(text)) return { font: await getFont(family, bold, italic), text };
    const key = `${family}|${bold}|${italic}`;
    let uni = unicodeCache.get(key);
    if (!uni) {
      const font = await outDoc.embedFont(await loadUnicodeFont(family, bold, italic), { subset: true });
      uni = { font, chars: new Set(font.getCharacterSet()) };
      unicodeCache.set(key, uni);
    }
    let safe = '';
    for (const ch of text) {
      if (ch === '\t' || uni.chars.has(ch.codePointAt(0)!)) safe += ch;
      else {
        replaced.add(ch);
        safe += REPLACEMENT_CHAR;
      }
    }
    return { font: uni.font, text: safe };
  };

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

    const annotations = annotationsByPage.get(meta.id) ?? [];
    for (const a of annotations) {
      if (a.kind === 'freehand' && a.points && a.points.length > 1) {
        for (let i = 1; i < a.points.length; i++) {
          page.drawLine({
            start: a.points[i - 1],
            end: a.points[i],
            thickness: a.strokeWidth ?? 2,
            color: toColor(a.color),
            opacity: a.opacity,
          });
        }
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
      const { y: coverY, height: coverHeight } = coverRectFor(edit.y, edit.height);
      page.drawRectangle({
        x: edit.x - 1,
        y: coverY,
        width: edit.width + 2,
        height: coverHeight,
        color: toColor(edit.coverColor),
      });
      if (edit.text.length > 0) {
        const { font, text } = await fontForText(edit.fontFamily, edit.bold, edit.italic, edit.text);
        page.drawText(text, {
          x: edit.x,
          y: edit.y,
          size: edit.fontSize,
          font,
          color: toColor(edit.color),
        });
      }
    }

    const addedTexts = addedTextsByPage.get(meta.id) ?? [];
    for (const t of addedTexts) {
      if (t.text.length === 0) continue;
      const lines = t.text.split(/\r?\n/);
      let cursorY = t.y + t.height - t.fontSize;
      for (const line of lines) {
        const { font, text } = await fontForText(t.fontFamily, t.bold, t.italic, line);
        page.drawText(text, {
          x: t.x,
          y: cursorY,
          size: t.fontSize,
          font,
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
