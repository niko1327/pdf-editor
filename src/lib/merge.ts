import { PDFDocument } from 'pdf-lib';
import { buildExportedPdf } from './pdfExport';
import { loadPdf } from './pdfEngine';
import { useDocStore } from '../store/documentStore';
import type { PageMeta } from '../types';

/** Treat image pixels as 96dpi and convert to 72dpi PDF points, so a dropped photo or
 * screenshot becomes a sensibly-sized page instead of an arbitrarily huge or tiny one. */
const PX_TO_PT = 0.75;

export function isPdfFile(file: File): boolean {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}

export function isImageFile(file: File): boolean {
  return /^image\/(png|jpe?g)$/.test(file.type) || /\.(png|jpe?g)$/i.test(file.name);
}

export function isSupportedFile(file: File): boolean {
  return isPdfFile(file) || isImageFile(file);
}

/** Appends one file to `doc` as page(s): a PDF's pages are copied in as-is; an image becomes a
 * single new page sized to fit it exactly. */
async function appendFile(doc: PDFDocument, file: File): Promise<void> {
  if (isPdfFile(file)) {
    const otherBytes = await file.arrayBuffer();
    const otherDoc = await PDFDocument.load(otherBytes);
    const copied = await doc.copyPages(otherDoc, otherDoc.getPageIndices());
    for (const p of copied) doc.addPage(p);
    return;
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const isPng = file.type === 'image/png' || /\.png$/i.test(file.name);
  const image = isPng ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  const width = image.width * PX_TO_PT;
  const height = image.height * PX_TO_PT;
  const page = doc.addPage([width, height]);
  page.drawImage(image, { x: 0, y: 0, width, height });
}

async function pdfDocToPageMetas(bytes: ArrayBuffer): Promise<PageMeta[]> {
  const doc = await loadPdf(bytes.slice(0));
  const pages: PageMeta[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const view = page.getViewport({ scale: 1, rotation: 0 });
    pages.push({
      id: crypto.randomUUID(),
      sourceIndex: i - 1,
      rotation: (page.rotate % 360) as 0 | 90 | 180 | 270,
      width: view.width,
      height: view.height,
    });
  }
  return pages;
}

/** Appends every page of every given file -- PDFs copied in as-is, images converted to their
 * own full page -- to the CURRENTLY OPEN document in a single pass, then reloads the store
 * with the combined result. Used by the "Merge PDF" file picker and drag-and-drop onto the
 * editor. */
export async function mergeFiles(files: File[]): Promise<void> {
  const supported = files.filter(isSupportedFile);
  if (supported.length === 0) {
    throw new Error('No PDF or image files were provided.');
  }

  const store = useDocStore.getState();
  const { originalBytes, pages, edits, sourceFonts, fileName } = store;
  if (!originalBytes) return;

  store.setMerging(true);
  try {
    const bakedBytes = await buildExportedPdf({ originalBytes, pages, edits, sourceFonts });
    const combined = await PDFDocument.load(bakedBytes);
    for (const file of supported) await appendFile(combined, file);

    const mergedBytes: ArrayBuffer = (await combined.save()).slice().buffer;
    const newPages = await pdfDocToPageMetas(mergedBytes);
    useDocStore.getState().loadDocument(mergedBytes, fileName ?? 'document.pdf', newPages);
  } finally {
    store.setMerging(false);
  }
}

/** Builds a brand-new document from scratch out of one or more files -- PDFs and/or images,
 * combined in the given order -- for opening as the initial document (no editor session open
 * yet). Returns everything `loadDocument` needs. */
export async function createDocumentFromFiles(
  files: File[],
): Promise<{ bytes: ArrayBuffer; fileName: string; pages: PageMeta[] }> {
  const supported = files.filter(isSupportedFile);
  if (supported.length === 0) {
    throw new Error('No PDF or image files were provided.');
  }

  const doc = await PDFDocument.create();
  for (const file of supported) await appendFile(doc, file);

  const bytes: ArrayBuffer = (await doc.save()).slice().buffer;
  const pages = await pdfDocToPageMetas(bytes);
  const first = supported[0];
  const suggestedName = isPdfFile(first) ? first.name : first.name.replace(/\.[^.]+$/, '') + '.pdf';
  return { bytes, fileName: suggestedName, pages };
}
