import { StandardFonts } from 'pdf-lib';
import type { FontFamily } from '../types';

/** The three families pdf-lib can draw without embedding anything (PDF "standard 14" fonts). */
export function isStandardFamily(family: FontFamily): family is 'Helvetica' | 'TimesRoman' | 'Courier' {
  return family === 'Helvetica' || family === 'TimesRoman' || family === 'Courier';
}

export function standardFontFor(family: FontFamily, bold: boolean, italic: boolean): StandardFonts {
  switch (family) {
    case 'TimesRoman':
      if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
      if (bold) return StandardFonts.TimesRomanBold;
      if (italic) return StandardFonts.TimesRomanItalic;
      return StandardFonts.TimesRoman;
    case 'Courier':
      if (bold && italic) return StandardFonts.CourierBoldOblique;
      if (bold) return StandardFonts.CourierBold;
      if (italic) return StandardFonts.CourierOblique;
      return StandardFonts.Courier;
    case 'Helvetica':
    default:
      if (bold && italic) return StandardFonts.HelveticaBoldOblique;
      if (bold) return StandardFonts.HelveticaBold;
      if (italic) return StandardFonts.HelveticaOblique;
      return StandardFonts.Helvetica;
  }
}

/** On-screen fonts. The bundled families use the exact same font files as the export
 * (loaded via @fontsource CSS in main.tsx), so what you see is what gets saved. */
export const CSS_FONT_STACK: Record<FontFamily, string> = {
  Arial: 'Arimo, Arial, Helvetica, sans-serif',
  TimesNewRoman: 'Tinos, "Times New Roman", Times, serif',
  CourierNew: 'Cousine, "Courier New", Courier, monospace',
  Calibri: 'Carlito, Calibri, sans-serif',
  Cambria: 'Caladea, Cambria, serif',
  Helvetica: 'Helvetica, Arimo, Arial, sans-serif',
  TimesRoman: 'Times, Tinos, "Times New Roman", serif',
  Courier: 'Courier, Cousine, "Courier New", monospace',
};

export const FONT_FAMILY_OPTIONS: { value: FontFamily; label: string }[] = [
  { value: 'Arial', label: 'Arial' },
  { value: 'TimesNewRoman', label: 'Times New Roman' },
  { value: 'CourierNew', label: 'Courier New' },
  { value: 'Calibri', label: 'Calibri' },
  { value: 'Cambria', label: 'Cambria' },
  { value: 'Helvetica', label: 'Helvetica (built-in PDF font)' },
  { value: 'TimesRoman', label: 'Times (built-in PDF font)' },
  { value: 'Courier', label: 'Courier (built-in PDF font)' },
];

/** Strips a subset tag like "ABCDEF+" and normalizes for matching. */
export function cleanFontName(name: string): string {
  return name.replace(/^[A-Z]{6}\+/, '');
}

/** Picks the closest family for a font name found in the PDF (e.g. "ArialMT", "Calibri-Bold",
 * "TimesNewRomanPS-BoldItalicMT"), plus bold/italic from the name and pdf.js's own flags. */
export function classifyFontName(
  rawName: string,
  hints: { bold?: boolean; black?: boolean; italic?: boolean; cssFamily?: string } = {},
): { family: FontFamily; bold: boolean; italic: boolean } {
  const n = cleanFontName(rawName).toLowerCase().replace(/[\s_-]/g, '');
  const css = (hints.cssFamily ?? '').toLowerCase();
  const bold = !!hints.bold || !!hints.black || /bold|black|heavy|semibold|demi/.test(n);
  const italic = !!hints.italic || /italic|oblique/.test(n);

  let family: FontFamily;
  if (/calibri|carlito/.test(n)) family = 'Calibri';
  else if (/cambria|caladea/.test(n)) family = 'Cambria';
  else if (/couriernew|cousine|liberationmono/.test(n)) family = 'CourierNew';
  else if (/^courier/.test(n)) family = 'Courier';
  else if (/timesnewroman|tinos|liberationserif/.test(n)) family = 'TimesNewRoman';
  else if (/^times/.test(n)) family = 'TimesRoman';
  else if (/^helvetica/.test(n)) family = 'Helvetica';
  else if (/arial|arimo|liberationsans|helvet/.test(n)) family = 'Arial';
  else if (/mono|consolas|menlo|courier/.test(n) || css === 'monospace') family = 'CourierNew';
  else if (/georgia|garamond|minion|palatino|bookman|serif/.test(n.replace(/sans/g, '')) || css === 'serif')
    family = 'TimesNewRoman';
  else family = 'Arial';
  return { family, bold, italic };
}
