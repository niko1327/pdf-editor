import type { ExportInput } from './pdfExport';
import { findUnsupportedChars, REPLACEMENT_CHAR } from './winAnsi';
import { useDocStore } from '../store/documentStore';

/** Runs the pdf-lib save in a Web Worker so exporting a large document never freezes the UI. */
export function exportPdfInWorker(input: ExportInput): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/export.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<{ ok: true; bytes: Uint8Array } | { ok: false; error: string }>) => {
      worker.terminate();
      if (ev.data.ok) resolve(ev.data.bytes);
      else reject(new Error(ev.data.error));
    };
    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(err.message));
    };
    worker.postMessage(input);
  });
}

export function downloadPdf(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Asks before exporting text the built-in fonts can't draw. Returns false if the user cancels. */
export function confirmUnsupportedChars(edits: ExportInput['edits']): boolean {
  const missing = findUnsupportedChars(edits);
  if (missing.length === 0) return true;
  const shown = missing.slice(0, 20).join(' ') + (missing.length > 20 ? ' …' : '');
  return window.confirm(
    `Some characters in your text can't be drawn with the built-in PDF fonts ` +
      `(Helvetica, Times, Courier) and will appear as "${REPLACEMENT_CHAR}" in the exported file:\n\n` +
      `${shown}\n\nExport anyway?`,
  );
}

/** Exports the whole open document and downloads it. Shared by the Export button and Ctrl+S. */
export async function saveDocument(): Promise<void> {
  const { originalBytes, pages, edits, fileName, isSaving, setSaving } = useDocStore.getState();
  if (!originalBytes || isSaving) return;
  if (!confirmUnsupportedChars(edits)) return;
  setSaving(true);
  try {
    const bytes = await exportPdfInWorker({ originalBytes, pages, edits });
    const base = (fileName ?? 'document.pdf').replace(/\.pdf$/i, '');
    downloadPdf(bytes, `${base}-edited.pdf`);
    // Only mark clean if nothing changed while the export was running.
    const now = useDocStore.getState();
    if (now.pages === pages && now.edits === edits) now.markSaved();
  } catch (err) {
    console.error(err);
    window.alert('Export failed: ' + (err instanceof Error ? err.message : String(err)));
  } finally {
    setSaving(false);
  }
}
