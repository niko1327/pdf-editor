import type { PDFDocument, PDFFont, PDFPage, RGB as PdfRGB } from 'pdf-lib';
import type { FontFamily } from '../types';
import { isStandardFamily, standardFontFor } from './fonts';
import { fontSourcesFor } from './bundledFonts';
import { isWinAnsi, REPLACEMENT_CHAR } from './winAnsi';

interface LoadedFont {
  font: PDFFont;
  has: (ch: string) => boolean;
}

/** Draws text into a pdf-lib document, picking per character the first font in the family's
 * chain that has the glyph: standard font or bundled look-alike, then its other Unicode subsets,
 * then DejaVu. Characters no font has become "?" and are reported in `replaced`. */
export class TextDrawer {
  private loaded = new Map<string, Promise<LoadedFont>>();
  private doc: PDFDocument;
  readonly replaced: Set<string>;

  constructor(doc: PDFDocument, replaced: Set<string>) {
    this.doc = doc;
    this.replaced = replaced;
  }

  private load(key: string, make: () => Promise<LoadedFont>): Promise<LoadedFont> {
    let p = this.loaded.get(key);
    if (!p) {
      p = make();
      this.loaded.set(key, p);
    }
    return p;
  }

  private chain(family: FontFamily, bold: boolean, italic: boolean): (() => Promise<LoadedFont>)[] {
    const out: (() => Promise<LoadedFont>)[] = [];
    if (isStandardFamily(family)) {
      const std = standardFontFor(family, bold, italic);
      out.push(() =>
        this.load(`std|${std}`, async () => ({ font: await this.doc.embedFont(std), has: isWinAnsi })),
      );
    }
    for (const src of fontSourcesFor(family, bold, italic)) {
      out.push(() =>
        this.load(src.key, async () => {
          const font = await this.doc.embedFont(await src.load(), { subset: true });
          const chars = new Set(font.getCharacterSet());
          return { font, has: (ch: string) => chars.has(ch.codePointAt(0)!) };
        }),
      );
    }
    return out;
  }

  /** Splits text into runs that each use one font. */
  async segments(text: string, family: FontFamily, bold: boolean, italic: boolean): Promise<{ font: PDFFont; text: string }[]> {
    const chain = this.chain(family, bold, italic);
    const segs: { font: PDFFont; text: string }[] = [];
    for (const raw of text) {
      const ch = raw === '\t' ? ' ' : raw;
      let picked: LoadedFont | null = null;
      for (const get of chain) {
        const f = await get();
        if (f.has(ch)) {
          picked = f;
          break;
        }
      }
      let out = ch;
      if (!picked) {
        this.replaced.add(ch);
        out = REPLACEMENT_CHAR;
        picked = await chain[0]();
      }
      const last = segs[segs.length - 1];
      if (last && last.font === picked.font) last.text += out;
      else segs.push({ font: picked.font, text: out });
    }
    return segs;
  }

  /** Draws one line with its baseline starting at (x, y). Returns the advance width. */
  async drawLine(
    page: PDFPage,
    text: string,
    opts: { x: number; y: number; size: number; family: FontFamily; bold: boolean; italic: boolean; color: PdfRGB },
  ): Promise<number> {
    let cursor = opts.x;
    for (const seg of await this.segments(text, opts.family, opts.bold, opts.italic)) {
      page.drawText(seg.text, { x: cursor, y: opts.y, size: opts.size, font: seg.font, color: opts.color });
      cursor += seg.font.widthOfTextAtSize(seg.text, opts.size);
    }
    return cursor - opts.x;
  }
}
