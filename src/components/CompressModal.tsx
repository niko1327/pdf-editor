import { useEffect, useState } from 'react';
import { useDocStore } from '../store/documentStore';
import { compressPdf, formatBytes, COMPRESS_PRESETS, type CompressPreset } from '../lib/compress';
import { downloadPdf } from '../lib/exportClient';
import { Icon } from './Icon';
import './CompressModal.css';

type Status = 'idle' | 'working' | 'done' | 'error';

export function CompressModal({ onClose }: { onClose: () => void }) {
  const [presetId, setPresetId] = useState<CompressPreset['id']>('balanced');
  const [status, setStatus] = useState<Status>('idle');
  const [progress, setProgress] = useState({ page: 0, total: 0 });
  const [result, setResult] = useState<{ bytes: Uint8Array; originalSize: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && status !== 'working') {
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [status, onClose]);

  const preset = COMPRESS_PRESETS.find((p) => p.id === presetId)!;

  const handleCompress = async () => {
    const { originalBytes, pages, edits, sourceFonts } = useDocStore.getState();
    if (!originalBytes) return;
    setStatus('working');
    setError(null);
    setProgress({ page: 0, total: pages.length });
    try {
      const bytes = await compressPdf({
        originalBytes,
        pages,
        edits,
        sourceFonts,
        preset,
        onProgress: (page, total) => setProgress({ page, total }),
      });
      setResult({ bytes, originalSize: originalBytes.byteLength });
      setStatus('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus('error');
    }
  };

  const handleDownload = () => {
    if (!result) return;
    const { fileName } = useDocStore.getState();
    const base = (fileName ?? 'document.pdf').replace(/\.pdf$/i, '');
    downloadPdf(result.bytes, `${base}-compressed.pdf`);
  };

  const reduction = result ? Math.round((1 - result.bytes.byteLength / result.originalSize) * 100) : 0;
  const madeItBigger = result ? result.bytes.byteLength >= result.originalSize : false;

  return (
    <div className="compress-modal__overlay" onClick={status === 'working' ? undefined : onClose}>
      <div className="compress-modal" role="dialog" aria-modal="true" aria-labelledby="compress-title" onClick={(e) => e.stopPropagation()}>
        <div className="compress-modal__header">
          <h2 id="compress-title">Compress PDF</h2>
          {status !== 'working' && (
            <button className="compress-modal__close" onClick={onClose} type="button" aria-label="Close">
              <Icon name="close" size={16} />
            </button>
          )}
        </div>

        {status !== 'done' && (
          <p className="compress-modal__hint">
            Flattens each page into an optimized image — great for photo-heavy PDFs and scans. The result won't have
            selectable or searchable text.
          </p>
        )}

        {status === 'idle' && (
          <>
            <div className="compress-modal__presets">
              {COMPRESS_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`compress-modal__preset${presetId === p.id ? ' compress-modal__preset--active' : ''}`}
                  onClick={() => setPresetId(p.id)}
                >
                  <span className="compress-modal__preset-label">{p.label}</span>
                  <span className="compress-modal__preset-desc">{p.description}</span>
                </button>
              ))}
            </div>
            <div className="compress-modal__actions">
              <button className="compress-modal__primary" type="button" onClick={handleCompress}>
                Compress
              </button>
            </div>
          </>
        )}

        {status === 'working' && (
          <div className="compress-modal__progress">
            <div className="compress-modal__spinner" />
            <p>
              Compressing page {progress.page} of {progress.total}…
            </p>
            <div className="compress-modal__bar">
              <div className="compress-modal__bar-fill" style={{ width: `${progress.total ? (progress.page / progress.total) * 100 : 0}%` }} />
            </div>
          </div>
        )}

        {status === 'error' && (
          <div className="compress-modal__error">
            <p>Compression failed: {error}</p>
            <button className="compress-modal__primary" type="button" onClick={handleCompress}>
              Try again
            </button>
          </div>
        )}

        {status === 'done' && result && (
          <div className="compress-modal__result">
            <div className="compress-modal__sizes">
              <div>
                <span className="compress-modal__size-label">Original</span>
                <span className="compress-modal__size-value mono">{formatBytes(result.originalSize)}</span>
              </div>
              <Icon name="chevronDown" size={16} />
              <div>
                <span className="compress-modal__size-label">Compressed</span>
                <span className="compress-modal__size-value mono">{formatBytes(result.bytes.byteLength)}</span>
              </div>
            </div>
            {madeItBigger ? (
              <p className="compress-modal__warning">
                This document is mostly text, so flattening it to images made the file larger, not smaller. Downloading
                isn't recommended — try "High quality" instead, or keep your original file.
              </p>
            ) : (
              <p className="compress-modal__success">{reduction}% smaller. Text will no longer be selectable in this copy.</p>
            )}
            <div className="compress-modal__actions">
              <button className="compress-modal__secondary" type="button" onClick={() => setStatus('idle')}>
                Try another setting
              </button>
              <button className="compress-modal__primary" type="button" onClick={handleDownload}>
                Download {madeItBigger ? 'anyway' : ''}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
