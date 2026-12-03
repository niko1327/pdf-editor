import { buildExportedPdf } from '../lib/pdfExport';
import type { ExportInput } from '../lib/pdfExport';

type Response = { ok: true; bytes: Uint8Array; replaced: string[] } | { ok: false; error: string };

self.onmessage = async (ev: MessageEvent<ExportInput>) => {
  try {
    const replaced = new Set<string>();
    const bytes = await buildExportedPdf(ev.data, replaced);
    const response: Response = { ok: true, bytes, replaced: Array.from(replaced) };
    (self as unknown as Worker).postMessage(response, [bytes.buffer]);
  } catch (err) {
    const response: Response = { ok: false, error: err instanceof Error ? err.message : String(err) };
    (self as unknown as Worker).postMessage(response);
  }
};
