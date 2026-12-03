import type { ExportInput } from './pdfExport';
import { REPLACEMENT_CHAR } from './winAnsi';
import { toast } from './toast';
import { useDocStore } from '../store/documentStore';

export interface ExportResult {
  bytes: Uint8Array;
  /** Characters no bundled font could draw (e.g. emoji); they appear as "?". */
  replaced: string[];
}

/** Runs the pdf-lib save in a Web Worker so exporting a large document never freezes the UI. */
export function exportPdfInWorker(input: ExportInput): Promise<ExportResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/export.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<({ ok: true } & ExportResult) | { ok: false; error: string }>) => {
      worker.terminate();
      if (ev.data.ok) resolve({ bytes: ev.data.bytes, replaced: ev.data.replaced });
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

/** Tells the user which characters had to be replaced, if any. */
export function reportReplacedChars(replaced: string[]): void {
  if (replaced.length === 0) return;
  const shown = replaced.slice(0, 20).join(' ') + (replaced.length > 20 ? ' …' : '');
  toast(`Some characters aren't in any available font and appear as "${REPLACEMENT_CHAR}": ${shown}`, {
    kind: 'warning',
    durationMs: 10000,
  });
}

/** Exports the whole open document and downloads it. Shared by the Export button and Ctrl+S. */
export async function saveDocument(): Promise<boolean> {
  const { originalBytes, pages, edits, sourceFonts, fileName, isSaving, setSaving } = useDocStore.getState();
  if (!originalBytes || isSaving) return false;
  setSaving(true);
  try {
    const { bytes, replaced } = await exportPdfInWorker({ originalBytes, pages, edits, sourceFonts });
    const base = (fileName ?? 'document.pdf').replace(/\.pdf$/i, '');
    const name = `${base}-edited.pdf`;
    downloadPdf(bytes, name);
    toast(`Downloaded ${name}`, { kind: 'success' });
    reportReplacedChars(replaced);
    // Only mark clean if nothing changed while the export was running.
    const now = useDocStore.getState();
    if (now.pages === pages && now.edits === edits) now.markSaved();
    return true;
  } catch (err) {
    console.error(err);
    toast('Export failed: ' + (err instanceof Error ? err.message : String(err)), { kind: 'error' });
    return false;
  } finally {
    setSaving(false);
  }
}
