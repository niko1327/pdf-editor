import type { DocumentEdits } from '../types';

/** The 14 standard PDF fonts pdf-lib embeds (Helvetica, Times, Courier) can only encode the
 * WinAnsi character set: Latin-1 plus a few typographic extras. Anything else (Cyrillic, Greek,
 * arrows, emoji, ...) makes pdf-lib throw and would abort the whole export. */
const WINANSI_EXTRAS = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');

export const REPLACEMENT_CHAR = '?';

export function isWinAnsi(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  if (code === 0x09) return true; // tab
  if (code >= 0x20 && code <= 0x7e) return true;
  if (code >= 0xa0 && code <= 0xff) return true;
  return WINANSI_EXTRAS.has(ch);
}

/** Replaces every character the standard fonts can't draw with `?` so export never fails. */
export function toWinAnsi(text: string): string {
  let out = '';
  for (const ch of text) out += isWinAnsi(ch) ? ch : REPLACEMENT_CHAR;
  return out;
}

/** Distinct characters in the user's text that will be replaced on export. */
export function findUnsupportedChars(edits: DocumentEdits): string[] {
  const found = new Set<string>();
  const texts = [
    ...Object.values(edits.textEdits).map((e) => e.text),
    ...Object.values(edits.addedTexts).map((t) => t.text),
  ];
  for (const text of texts) {
    for (const ch of text) {
      if (ch !== '\n' && ch !== '\r' && !isWinAnsi(ch)) found.add(ch);
    }
  }
  return Array.from(found);
}
