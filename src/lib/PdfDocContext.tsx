import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { loadPdf, type PDFDocumentProxy } from './pdfEngine';
import { useDocStore } from '../store/documentStore';

const PdfDocContext = createContext<PDFDocumentProxy | null>(null);

export function usePdfDocument(): PDFDocumentProxy | null {
  return useContext(PdfDocContext);
}

/** Loads a pdf.js document from the store's original bytes. Always hands pdf.js a COPY of the
 * buffer -- pdf.js can take ownership of and zero out an ArrayBuffer it's given, and the original
 * bytes must stay intact since pdf-lib re-reads them from scratch on every export. */
export function PdfDocProvider({ children }: { children: ReactNode }) {
  const originalBytes = useDocStore((s) => s.originalBytes);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);

  useEffect(() => {
    if (!originalBytes) {
      setDoc(null);
      return;
    }
    let cancelled = false;
    loadPdf(originalBytes.slice(0)).then((d) => {
      if (!cancelled) setDoc(d);
    });
    return () => {
      cancelled = true;
    };
  }, [originalBytes]);

  return <PdfDocContext.Provider value={doc}>{children}</PdfDocContext.Provider>;
}
