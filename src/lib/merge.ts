import { PDFDocument } from 'pdf-lib';
import { buildExportedPdf } from './pdfExport';
import { loadPdf } from './pdfEngine';
import { useDocStore } from '../store/documentStore';
import type { PageMeta } from '../types';

export function isPdfFile(file: File): boolean {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}

/** Appends every page of every given PDF file (in order) to the current document in a single
 * pass, then reloads the store with the combined result. Used by both the "Merge PDF" file
 * picker and drag-and-drop of files onto the editor. */
export async function mergePdfFiles(files: File[]): Promise<void> {
  const pdfFiles = files.filter(isPdfFile);
  if (pdfFiles.length === 0) {
    throw new Error('No PDF files were dropped.');
  }

  const store = useDocStore.getState();
  const { originalBytes, pages, edits, fileName } = store;
  if (!originalBytes) return;

  store.setMerging(true);
  try {
    const bakedBytes = await buildExportedPdf({ originalBytes, pages, edits });
    const combined = await PDFDocument.load(bakedBytes);

    for (const file of pdfFiles) {
      const otherBytes = await file.arrayBuffer();
      const otherDoc = await PDFDocument.load(otherBytes);
      const copied = await combined.copyPages(otherDoc, otherDoc.getPageIndices());
      for (const p of copied) combined.addPage(p);
    }

    const mergedBytes: ArrayBuffer = (await combined.save()).slice().buffer;
    const doc = await loadPdf(mergedBytes.slice(0));
    const newPages: PageMeta[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const view = page.getViewport({ scale: 1, rotation: 0 });
      newPages.push({
        id: crypto.randomUUID(),
        sourceIndex: i - 1,
        rotation: (page.rotate % 360) as 0 | 90 | 180 | 270,
        width: view.width,
        height: view.height,
      });
    }
    useDocStore.getState().loadDocument(mergedBytes, fileName ?? 'document.pdf', newPages);
  } finally {
    store.setMerging(false);
  }
}
