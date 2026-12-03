import type { PDFDocument, PDFFont, PDFPage, RGB as PdfRGB } from 'pdf-lib';
import type { FontFamily, SourceFont } from '../types';
import { splitBySourceFont } from './sourceText';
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

  /** The PDF's own font, embedded whole (it's already a subset). null if it can't be embedded. */
  private async sourceFont(src: SourceFont): Promise<LoadedFont | null> {
    try {
      return await this.load(`src|${src.key}`, async () => {
        const font = await this.doc.embedFont(src.data, { subset: false });
        const chars = new Set(font.getCharacterSet());
        return { font, has: (ch: string) => chars.has(ch.codePointAt(0)!) };
      });
    } catch {
      return null;
    }
  }

  /** Draws one line with its baseline starting at (x, y). With `source`, characters the original
   * font contains use it (identical glyphs); the rest use the look-alike family. */
  async drawLine(
    page: PDFPage,
    text: string,
    opts: { x: number; y: number; size: number; family: FontFamily; bold: boolean; italic: boolean; color: PdfRGB; source?: SourceFont },
  ): Promise<number> {
    let cursor = opts.x;
    const draw = (t: string, font: PDFFont) => {
      page.drawText(t, { x: cursor, y: opts.y, size: opts.size, font, color: opts.color });
      cursor += font.widthOfTextAtSize(t, opts.size);
    };
    const src = opts.source ? await this.sourceFont(opts.source) : null;
    for (const part of splitBySourceFont(text, src ? opts.source!.chars : null)) {
      if (part.source && src && [...part.text].every((ch) => src.has(ch))) {
        draw(part.text, src.font);
        continue;
      }
      for (const seg of await this.segments(part.text, opts.family, opts.bold, opts.italic)) draw(seg.text, seg.font);
    }
    return cursor - opts.x;
  }
}
