import { PDFDocument } from 'pdf-lib';
import { buildExportedPdf } from './pdfExport';
import { loadPdf } from './pdfEngine';
import type { DocumentEdits, PageMeta, SourceFont } from '../types';

export interface CompressPreset {
  id: 'high' | 'balanced' | 'small';
  label: string;
  description: string;
  scale: number;
  quality: number;
}

export const COMPRESS_PRESETS: CompressPreset[] = [
  { id: 'high', label: 'High quality', description: 'Best for detailed scans and photos', scale: 2, quality: 0.92 },
  { id: 'balanced', label: 'Balanced', description: 'Good quality, noticeably smaller — recommended', scale: 1.5, quality: 0.8 },
  { id: 'small', label: 'Smallest size', description: 'Best for quick email or web sharing', scale: 1, quality: 0.6 },
];

export interface CompressInput {
  originalBytes: ArrayBuffer;
  pages: PageMeta[];
  edits: DocumentEdits;
  sourceFonts?: Record<string, SourceFont>;
  preset: CompressPreset;
  onProgress?: (page: number, total: number) => void;
}

/** Reduces file size by flattening every page to a resampled, re-compressed JPEG image.
 * This is the most reliable way to shrink image-heavy PDFs (scans, slide decks, photo
 * exports) without a full content-stream image-replacement pipeline, at the cost of making
 * the resulting text non-selectable/non-searchable -- callers should surface that trade-off. */
export async function compressPdf({ originalBytes, pages, edits, sourceFonts, preset, onProgress }: CompressInput): Promise<Uint8Array> {
  const baked = await buildExportedPdf({ originalBytes, pages, edits, sourceFonts });
  const doc = await loadPdf(baked.slice().buffer);
  const outDoc = await PDFDocument.create();

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  for (let i = 1; i <= doc.numPages; i++) {
    onProgress?.(i, doc.numPages);
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: preset.scale });
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', preset.quality));
    if (!blob) throw new Error('Failed to encode a page as JPEG.');
    const jpgBytes = new Uint8Array(await blob.arrayBuffer());
    const image = await outDoc.embedJpg(jpgBytes);

    const outPage = outDoc.addPage([canvas.width / preset.scale, canvas.height / preset.scale]);
    outPage.drawImage(image, { x: 0, y: 0, width: outPage.getWidth(), height: outPage.getHeight() });

    // Yield a frame between pages so the progress UI stays responsive on longer documents.
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }

  return outDoc.save();
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIndex]}`;
}
