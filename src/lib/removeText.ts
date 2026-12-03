import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRawStream,
  decodePDFRawStream,
  type PDFDocument,
  type PDFPage,
} from 'pdf-lib';
import { Encodings, Font, type IFontNames } from '@pdf-lib/standard-fonts';
import type { Rect } from '../types';

/* Removes the original glyphs of edited lines from a page's content stream, so the old text is
 * really gone from the exported file (not just painted over: covered text can still be copied,
 * searched or extracted). It replays the text-drawing operators to find where each glyph lands,
 * drops glyphs inside the given rectangles, and puts an equal-width gap in their place so every
 * other glyph keeps its exact position. Anything it can't interpret safely (Type3 fonts,
 * non-Identity CID encodings, text inside Form XObjects) is left as is; the cover still hides it. */

// ---------------------------------------------------------------- tokenizer

type Tok =
  | { t: 'num'; v: number }
  | { t: 'str'; bytes: number[] }
  | { t: 'name'; v: string }
  | { t: 'arr'; items: Tok[] }
  | { t: 'other' };

interface Op {
  op: string;
  args: Tok[];
  start: number;
  end: number;
}

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25]);

function parseOps(b: Uint8Array): Op[] {
  let i = 0;
  const n = b.length;
  const ops: Op[] = [];
  let args: Tok[] = [];
  let argStart = -1;

  const skipWs = () => {
    while (i < n) {
      if (WS.has(b[i])) i++;
      else if (b[i] === 0x25) {
        while (i < n && b[i] !== 10 && b[i] !== 13) i++;
      } else break;
    }
  };

  const readLiteral = (): number[] => {
    // at '('
    i++;
    let depth = 1;
    const out: number[] = [];
    while (i < n) {
      const c = b[i++];
      if (c === 0x5c) {
        const e = b[i++];
        if (e === 0x6e) out.push(10);
        else if (e === 0x72) out.push(13);
        else if (e === 0x74) out.push(9);
        else if (e === 0x62) out.push(8);
        else if (e === 0x66) out.push(12);
        else if (e === 13) {
          if (b[i] === 10) i++;
        } else if (e === 10) {
          /* line continuation */
        } else if (e >= 0x30 && e <= 0x37) {
          let v = e - 0x30;
          for (let k = 0; k < 2 && b[i] >= 0x30 && b[i] <= 0x37; k++) v = v * 8 + (b[i++] - 0x30);
          out.push(v & 0xff);
        } else out.push(e);
      } else if (c === 0x28) {
        depth++;
        out.push(c);
      } else if (c === 0x29) {
        if (--depth === 0) break;
        out.push(c);
      } else out.push(c);
    }
    return out;
  };

  const readHex = (): number[] => {
    i++; // '<'
    let hex = '';
    while (i < n && b[i] !== 0x3e) {
      if (!WS.has(b[i])) hex += String.fromCharCode(b[i]);
      i++;
    }
    i++; // '>'
    if (hex.length % 2) hex += '0';
    const out: number[] = [];
    for (let k = 0; k < hex.length; k += 2) out.push(parseInt(hex.slice(k, k + 2), 16));
    return out;
  };

  const readRegular = (): string => {
    const s = i;
    while (i < n && !WS.has(b[i]) && !DELIM.has(b[i])) i++;
    return String.fromCharCode(...b.subarray(s, i));
  };

  const readToken = (): Tok | { t: 'op'; v: string } | null => {
    skipWs();
    if (i >= n) return null;
    const c = b[i];
    if (c === 0x28) return { t: 'str', bytes: readLiteral() };
    if (c === 0x3c) {
      if (b[i + 1] === 0x3c) {
        // dictionary: skip to matching >>
        i += 2;
        let depth = 1;
        while (i < n && depth > 0) {
          if (b[i] === 0x3c && b[i + 1] === 0x3c) {
            depth++;
            i += 2;
          } else if (b[i] === 0x3e && b[i + 1] === 0x3e) {
            depth--;
            i += 2;
          } else if (b[i] === 0x28) readLiteral();
          else i++;
        }
        return { t: 'other' };
      }
      return { t: 'str', bytes: readHex() };
    }
    if (c === 0x5b) {
      i++;
      const items: Tok[] = [];
      for (;;) {
        skipWs();
        if (i >= n) break;
        if (b[i] === 0x5d) {
          i++;
          break;
        }
        const t = readToken();
        if (!t) break;
        if (t.t === 'op') items.push({ t: 'other' });
        else items.push(t);
      }
      return { t: 'arr', items };
    }
    if (c === 0x2f) {
      i++;
      return { t: 'name', v: readRegular() };
    }
    if (c === 0x5d || c === 0x29 || c === 0x3e || c === 0x7b || c === 0x7d) {
      i++;
      return { t: 'other' };
    }
    const word = readRegular();
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) return { t: 'num', v: parseFloat(word) };
    if (word === 'true' || word === 'false' || word === 'null') return { t: 'other' };
    return { t: 'op', v: word };
  };

  for (;;) {
    skipWs();
    if (i >= n) break;
    const tokStart = i;
    const tok = readToken();
    if (!tok) break;
    if (argStart < 0) argStart = tokStart;
    if (tok.t !== 'op') {
      args.push(tok);
      continue;
    }
    if (tok.v === 'BI') {
      // inline image: skip to "EI" delimited by whitespace
      while (i < n - 1 && !(b[i] === 0x49 && b[i + 1] === 0x44 && WS.has(b[i + 2]))) i++;
      i += 3;
      while (i < n - 1 && !(WS.has(b[i - 1]) && b[i] === 0x45 && b[i + 1] === 0x49 && (i + 2 >= n || WS.has(b[i + 2])))) i++;
      i += 2;
    }
    ops.push({ op: tok.v, args, start: argStart, end: i });
    args = [];
    argStart = -1;
  }
  return ops;
}

// ---------------------------------------------------------------- fonts

interface FontMetrics {
  bytesPerCode: 1 | 2;
  width: (code: number) => number; // glyph-space units (1/1000 em)
}

const STANDARD = new Set<string>([
  'Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique',
  'Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique',
  'Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic', 'Symbol', 'ZapfDingbats',
]);

let winAnsiNames: Map<number, string> | null = null;
function winAnsiCodeToName(code: number): string | undefined {
  if (!winAnsiNames) {
    winAnsiNames = new Map();
    const maps = (Encodings.WinAnsi as unknown as { unicodeMappings: Record<number, [number, string]> }).unicodeMappings;
    for (const [c, name] of Object.values(maps)) winAnsiNames.set(c, name);
  }
  return winAnsiNames.get(code);
}

function num(o: unknown): number | undefined {
  return o instanceof PDFNumber ? o.asNumber() : undefined;
}

function fontMetrics(fontDict: PDFDict): FontMetrics | null {
  const subtype = fontDict.lookup(PDFName.of('Subtype'));
  const st = subtype instanceof PDFName ? subtype.decodeText() : '';
  if (st === 'Type3') return null;

  if (st === 'Type0') {
    const enc = fontDict.lookup(PDFName.of('Encoding'));
    const encName = enc instanceof PDFName ? enc.decodeText() : '';
    if (encName !== 'Identity-H' && encName !== 'Identity-V') return null;
    const desc = fontDict.lookup(PDFName.of('DescendantFonts'));
    const cid = desc instanceof PDFArray ? desc.lookup(0) : null;
    if (!(cid instanceof PDFDict)) return null;
    const dw = num(cid.lookup(PDFName.of('DW'))) ?? 1000;
    const widths = new Map<number, number>();
    const w = cid.lookup(PDFName.of('W'));
    if (w instanceof PDFArray) {
      let k = 0;
      while (k < w.size()) {
        const first = num(w.lookup(k));
        const next = w.lookup(k + 1);
        if (first === undefined) break;
        if (next instanceof PDFArray) {
          for (let j = 0; j < next.size(); j++) widths.set(first + j, num(next.lookup(j)) ?? dw);
          k += 2;
        } else {
          const last = num(next);
          const width = num(w.lookup(k + 2));
          if (last === undefined || width === undefined) break;
          for (let c = first; c <= last; c++) widths.set(c, width);
          k += 3;
        }
      }
    }
    return { bytesPerCode: 2, width: (c) => widths.get(c) ?? dw };
  }

  const widthsArr = fontDict.lookup(PDFName.of('Widths'));
  const firstChar = num(fontDict.lookup(PDFName.of('FirstChar'))) ?? 0;
  const descriptor = fontDict.lookup(PDFName.of('FontDescriptor'));
  const missing = descriptor instanceof PDFDict ? (num(descriptor.lookup(PDFName.of('MissingWidth'))) ?? 0) : 0;
  if (widthsArr instanceof PDFArray) {
    const ws: number[] = [];
    for (let k = 0; k < widthsArr.size(); k++) ws.push(num(widthsArr.lookup(k)) ?? missing);
    return { bytesPerCode: 1, width: (c) => ws[c - firstChar] ?? missing };
  }
  const base = fontDict.lookup(PDFName.of('BaseFont'));
  const baseName = base instanceof PDFName ? base.decodeText() : '';
  if (STANDARD.has(baseName)) {
    const font = Font.load(baseName as IFontNames);
    return {
      bytesPerCode: 1,
      width: (c) => {
        const name = winAnsiCodeToName(c);
        return name ? font.getWidthOfGlyph(name) ?? missing : missing;
      },
    };
  }
  return null;
}

// ---------------------------------------------------------------- matrices

type M = [number, number, number, number, number, number];
const ID: M = [1, 0, 0, 1, 0, 0];
const mul = (a: M, b: M): M => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5],
];
const apply = (m: M, x: number, y: number) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });

// ---------------------------------------------------------------- content I/O

function readContent(page: PDFPage): Uint8Array | null {
  const contents = page.node.Contents();
  const streams: PDFRawStream[] = [];
  if (contents instanceof PDFArray) {
    for (let k = 0; k < contents.size(); k++) {
      const s = contents.lookup(k);
      if (s instanceof PDFRawStream) streams.push(s);
      else return null;
    }
  } else if (contents instanceof PDFRawStream) streams.push(contents);
  else return null;
  const parts = streams.map((s) => decodePDFRawStream(s).decode());
  const total = parts.reduce((a, p) => a + p.length + 1, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
    out[o++] = 10;
  }
  return out;
}

const hex = (bytes: number[]) => '<' + bytes.map((x) => x.toString(16).padStart(2, '0')).join('') + '>';
const fmt = (v: number) => (Math.abs(v) < 1e-6 ? '0' : String(Math.round(v * 1000) / 1000));

// ---------------------------------------------------------------- main

/** Returns how many glyphs were removed. */
export function removeTextInRects(doc: PDFDocument, page: PDFPage, rects: Rect[]): number {
  if (rects.length === 0) return 0;
  const bytes = readContent(page);
  if (!bytes) return 0;
  const ops = parseOps(bytes);

  const fontsDict = page.node.Resources()?.lookup(PDFName.of('Font'));
  const metricsCache = new Map<string, FontMetrics | null>();
  const metricsFor = (name: string) => {
    if (!metricsCache.has(name)) {
      const fd = fontsDict instanceof PDFDict ? fontsDict.lookup(PDFName.of(name)) : undefined;
      metricsCache.set(name, fd instanceof PDFDict ? fontMetrics(fd) : null);
    }
    return metricsCache.get(name)!;
  };

  const inside = (p: { x: number; y: number }) =>
    rects.some((r) => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height);

  let ctm: M = ID;
  const stack: M[] = [];
  let tm: M = ID;
  let tlm: M = ID;
  let tc = 0, tw = 0, th = 1, tl = 0, rise = 0, fs = 1;
  let font: FontMetrics | null = null;

  const replacements: { start: number; end: number; text: string }[] = [];
  let removedTotal = 0;

  const nextLine = () => {
    tlm = mul([1, 0, 0, 1, 0, -tl], tlm);
    tm = tlm;
  };

  /** Advances through one TJ-style element list; returns rewritten TJ array text if any glyph was removed. */
  const show = (elems: Tok[]): string | null => {
    const out: (number[] | number)[] = []; // strings (bytes) or adjustments
    let removedHere = 0;
    const pushAdj = (v: number) => {
      const last = out[out.length - 1];
      if (typeof last === 'number') out[out.length - 1] = last + v;
      else out.push(v);
    };
    for (const el of elems) {
      if (el.t === 'num') {
        tm = mul([1, 0, 0, 1, (-el.v / 1000) * fs * th, 0], tm);
        pushAdj(el.v);
        continue;
      }
      if (el.t !== 'str') continue;
      const bpc = font?.bytesPerCode ?? 1;
      let kept: number[] = [];
      for (let k = 0; k + bpc - 1 < el.bytes.length; k += bpc) {
        const code = bpc === 2 ? (el.bytes[k] << 8) | el.bytes[k + 1] : el.bytes[k];
        const w0 = (font ? font.width(code) : 0) / 1000;
        const spacing = tc + (bpc === 1 && code === 32 ? tw : 0);
        const adv = (w0 * fs + spacing) * th;
        const trm = mul([fs * th, 0, 0, fs, 0, rise], mul(tm, ctm));
        const center = apply(trm, w0 / 2, 0.3);
        const glyphBytes = el.bytes.slice(k, k + bpc);
        if (font && inside(center)) {
          removedHere++;
          if (kept.length) {
            out.push(kept);
            kept = [];
          }
          // Same advance as the removed glyph, expressed as a TJ adjustment.
          pushAdj(-(adv / th / fs) * 1000);
        } else kept.push(...glyphBytes);
        tm = mul([1, 0, 0, 1, adv, 0], tm);
      }
      if (kept.length) out.push(kept);
    }
    if (removedHere === 0 || !font) return null;
    removedTotal += removedHere;
    return '[' + out.map((e) => (typeof e === 'number' ? fmt(e) : hex(e))).join(' ') + '] TJ';
  };

  for (const { op, args, start, end } of ops) {
    const nums = args.map((a) => (a.t === 'num' ? a.v : 0));
    switch (op) {
      case 'q':
        stack.push(ctm);
        break;
      case 'Q':
        ctm = stack.pop() ?? ID;
        break;
      case 'cm':
        if (nums.length === 6) ctm = mul(nums as M, ctm);
        break;
      case 'BT':
        tm = ID;
        tlm = ID;
        break;
      case 'Tc':
        tc = nums[0] ?? 0;
        break;
      case 'Tw':
        tw = nums[0] ?? 0;
        break;
      case 'Tz':
        th = (nums[0] ?? 100) / 100;
        break;
      case 'TL':
        tl = nums[0] ?? 0;
        break;
      case 'Ts':
        rise = nums[0] ?? 0;
        break;
      case 'Tf': {
        const nameTok = args[0];
        font = nameTok?.t === 'name' ? metricsFor(nameTok.v) : null;
        fs = nums[1] ?? 1;
        break;
      }
      case 'Td':
        tlm = mul([1, 0, 0, 1, nums[0] ?? 0, nums[1] ?? 0], tlm);
        tm = tlm;
        break;
      case 'TD':
        tl = -(nums[1] ?? 0);
        tlm = mul([1, 0, 0, 1, nums[0] ?? 0, nums[1] ?? 0], tlm);
        tm = tlm;
        break;
      case 'Tm':
        if (nums.length === 6) {
          tlm = nums as M;
          tm = tlm;
        }
        break;
      case 'T*':
        nextLine();
        break;
      case 'Tj': {
        const r = args[0] ? show([args[0]]) : null;
        if (r) replacements.push({ start, end, text: r });
        break;
      }
      case 'TJ': {
        const r = args[0]?.t === 'arr' ? show(args[0].items) : null;
        if (r) replacements.push({ start, end, text: r });
        break;
      }
      case "'": {
        nextLine();
        const r = args[0] ? show([args[0]]) : null;
        if (r) replacements.push({ start, end, text: `T* ${r}` });
        break;
      }
      case '"': {
        tw = nums[0] ?? 0;
        tc = nums[1] ?? 0;
        nextLine();
        const r = args[2] ? show([args[2]]) : null;
        if (r) replacements.push({ start, end, text: `${fmt(tw)} Tw ${fmt(tc)} Tc T* ${r}` });
        break;
      }
    }
  }

  if (replacements.length === 0) return 0;

  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let pos = 0;
  for (const r of replacements) {
    chunks.push(bytes.subarray(pos, r.start), enc.encode(r.text));
    pos = r.end;
  }
  chunks.push(bytes.subarray(pos));
  const total = chunks.reduce((a, c) => a + c.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(out)));
  return removedTotal;
}
