import type { FontFamily } from '../types';
import { loadUnicodeFont } from './unicodeFonts';

/** Bundled metric-compatible families: same character widths as the Microsoft originals,
 * so replaced text takes exactly the space the original did. */
const PACKAGE: Record<Exclude<FontFamily, 'Helvetica' | 'TimesRoman' | 'Courier'>, string> = {
  Arial: 'arimo',
  TimesNewRoman: 'tinos',
  CourierNew: 'cousine',
  Calibri: 'carlito',
  Cambria: 'caladea',
};

/** Unicode subsets, in the order they're tried for each character. */
const SUBSETS = ['latin', 'latin-ext', 'cyrillic', 'cyrillic-ext', 'greek', 'greek-ext', 'vietnamese', 'hebrew'];

// Each .woff becomes its own asset; only the pieces a document actually needs are downloaded.
const FILES = import.meta.glob('/node_modules/@fontsource/{arimo,tinos,cousine,carlito,caladea}/files/*-{400,700}-{normal,italic}.woff', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const cache = new Map<string, Promise<ArrayBuffer>>();
function fetchOnce(url: string): Promise<ArrayBuffer> {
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

export interface FontSource {
  key: string;
  load: () => Promise<ArrayBuffer>;
}

/** Ordered fonts to try for a bundled family: its subsets, then DejaVu as a last resort. */
export function fontSourcesFor(family: FontFamily, bold: boolean, italic: boolean): FontSource[] {
  const sources: FontSource[] = [];
  const pkg = (PACKAGE as Record<string, string | undefined>)[family];
  if (pkg) {
    const style = `${bold ? 700 : 400}-${italic ? 'italic' : 'normal'}`;
    for (const subset of SUBSETS) {
      const url = FILES[`/node_modules/@fontsource/${pkg}/files/${pkg}-${subset}-${style}.woff`];
      if (url) sources.push({ key: url, load: () => fetchOnce(url) });
    }
  }
  const dejavuFamily: FontFamily =
    family === 'TimesNewRoman' || family === 'TimesRoman' || family === 'Cambria'
      ? 'TimesRoman'
      : family === 'CourierNew' || family === 'Courier'
        ? 'Courier'
        : 'Helvetica';
  sources.push({ key: `dejavu|${dejavuFamily}|${bold}|${italic}`, load: () => loadUnicodeFont(dejavuFamily, bold, italic) });
  return sources;
}
