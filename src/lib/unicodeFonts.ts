import type { FontFamily } from '../types';
// DejaVu covers Latin Extended (č ć đ š ž ř ě ő ...), Cyrillic, Greek and many symbols.
// `?url` makes Vite emit each file as a separate asset: a font is only downloaded at export
// time, and only if some text actually needs it, so the app itself stays small.
import sans from 'dejavu-fonts-ttf/ttf/DejaVuSans.ttf?url';
import sansBold from 'dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf?url';
import sansOblique from 'dejavu-fonts-ttf/ttf/DejaVuSans-Oblique.ttf?url';
import sansBoldOblique from 'dejavu-fonts-ttf/ttf/DejaVuSans-BoldOblique.ttf?url';
import serif from 'dejavu-fonts-ttf/ttf/DejaVuSerif.ttf?url';
import serifBold from 'dejavu-fonts-ttf/ttf/DejaVuSerif-Bold.ttf?url';
import serifItalic from 'dejavu-fonts-ttf/ttf/DejaVuSerif-Italic.ttf?url';
import serifBoldItalic from 'dejavu-fonts-ttf/ttf/DejaVuSerif-BoldItalic.ttf?url';
import mono from 'dejavu-fonts-ttf/ttf/DejaVuSansMono.ttf?url';
import monoBold from 'dejavu-fonts-ttf/ttf/DejaVuSansMono-Bold.ttf?url';
import monoOblique from 'dejavu-fonts-ttf/ttf/DejaVuSansMono-Oblique.ttf?url';
import monoBoldOblique from 'dejavu-fonts-ttf/ttf/DejaVuSansMono-BoldOblique.ttf?url';

type DejaVuFamily = Extract<FontFamily, 'Helvetica' | 'TimesRoman' | 'Courier'>;

const URLS: Record<DejaVuFamily, [regular: string, bold: string, italic: string, boldItalic: string]> = {
  Helvetica: [sans, sansBold, sansOblique, sansBoldOblique],
  TimesRoman: [serif, serifBold, serifItalic, serifBoldItalic],
  Courier: [mono, monoBold, monoOblique, monoBoldOblique],
};

const cache = new Map<string, Promise<ArrayBuffer>>();

/** Fetches (once) the Unicode font matching a standard family/style. */
export function loadUnicodeFont(family: DejaVuFamily, bold: boolean, italic: boolean): Promise<ArrayBuffer> {
  const url = URLS[family][(bold ? 1 : 0) + (italic ? 2 : 0)];
  let p = cache.get(url);
  if (!p) {
    p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`Could not load font ${url} (${r.status})`);
      return r.arrayBuffer();
    });
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}
