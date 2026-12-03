# PDF Editor

A local, offline-first PDF editor. Upload a PDF, edit it in the browser, export the result — nothing leaves your machine.

## Run it

```bash
npm install
npm run dev
```

Then open the printed `http://localhost:5173` URL in your browser.

## Features

- **Edit text in place** — click any line of text on the page and rewrite it. The editor reads the
  line's real font (Arial, Times New Roman, Courier New, Calibri, Cambria…), weight, size, color and
  background, and redraws it at the exact original baseline with a metric-compatible font
  (Arimo, Tinos, Cousine, Carlito, Caladea), so the replacement matches the original.
- **Full control over edited lines** — select one to change its text, font, size, bold/italic, text
  color and background color, or set its X/Y position in points; drag it, or nudge it with the arrow
  keys (0.5 pt, Shift = 5 pt).
- **Any language** — č ć đ š ž, Cyrillic, Greek and more export correctly (DejaVu as a fallback).
- **Add text, images, highlights, shapes, and freehand drawing.**
- **Page operations** — reorder (drag thumbnails), rotate, duplicate, delete, insert blank pages.
- **Merge** — append all pages from another local PDF.
- **Undo/redo**, zoom, light/dark theme, keyboard shortcuts (`Ctrl+Z/Y`, `Ctrl+S` to export, `Ctrl+±/0` to zoom, `Delete` to remove the selected object).
- **Export** produces a new `-edited.pdf` file via a background Web Worker, so large documents don't freeze the UI.

## How it works

- [pdf.js](https://mozilla.github.io/pdf.js/) renders pages to canvas and extracts text positions for the click-to-edit overlay.
- [pdf-lib](https://pdf-lib.js.org/) rebuilds the final PDF on export: it covers edited text with a sampled background color and draws the replacement text (subset-embedded fonts, only downloaded when needed), copies/reorders/rotates pages, and embeds added images/annotations.
- Editing an existing line of text doesn't rewrite the PDF's internal content stream (that would require full font/glyph reconstruction); instead it overlays a matching cover rectangle and new text at export time. This is the same practical approach used by most browser-based PDF editors and looks seamless for ordinary documents.

## Build for production

```bash
npm run build
npm run preview
```
