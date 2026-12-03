/** Splits text into runs drawable with the PDF's original font (`source: true`) and runs that
 * need the look-alike fallback. Shared by the on-screen preview and the export so they agree. */
export function splitBySourceFont(text: string, sourceChars: string | null | undefined): { text: string; source: boolean }[] {
  const out: { text: string; source: boolean }[] = [];
  const has = sourceChars ? new Set(sourceChars) : null;
  for (const ch of text) {
    const source = !!has && (has.has(ch) || (ch === ' ' && has.has(' ')));
    const last = out[out.length - 1];
    if (last && last.source === source) last.text += ch;
    else out.push({ text: ch, source });
  }
  return out;
}
