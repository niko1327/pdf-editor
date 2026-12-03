/** The 14 standard PDF fonts pdf-lib embeds (Helvetica, Times, Courier) can only encode the
 * WinAnsi character set: Latin-1 plus a few typographic extras. Text with anything else
 * (č ć đ, Cyrillic, arrows, ...) is drawn with a bundled Unicode font instead. */
const WINANSI_EXTRAS = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');

export const REPLACEMENT_CHAR = '?';

export function isWinAnsi(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  if (code === 0x09) return true; // tab
  if (code >= 0x20 && code <= 0x7e) return true;
  if (code >= 0xa0 && code <= 0xff) return true;
  return WINANSI_EXTRAS.has(ch);
}

export function isAllWinAnsi(text: string): boolean {
  for (const ch of text) if (!isWinAnsi(ch)) return false;
  return true;
}
