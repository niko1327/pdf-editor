import type { PDFPageProxy, RenderTask } from 'pdfjs-dist';

/**
 * One shared queue for every pdf.js page paint (main view and thumbnails).
 *
 * Rasterizing a page is the most expensive thing the app does and it runs on the main thread,
 * so on a slow CPU several pages painting at once (or a stale paint from three zoom steps ago)
 * is what makes the UI stutter. The queue:
 *  - runs few jobs at a time (1 on low-end machines),
 *  - always starts the most important job first (visible main pages before thumbnails),
 *  - drops/cancels jobs whose result is no longer wanted.
 */

const cores = navigator.hardwareConcurrency || 4;
const memoryGb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
export const LOW_END = cores <= 4 || memoryGb <= 4;
const CONCURRENCY = LOW_END ? 1 : 2;

/** Largest bitmap we paint for one page. Bigger is sharper at high zoom but costs CPU + memory. */
export const MAX_PAGE_PIXELS = LOW_END ? 5_000_000 : 12_000_000;

export interface RenderJob {
  page: PDFPageProxy;
  /** Lower runs first. */
  priority: number;
  /** Does the paint; must hand the pdf.js task to `track`, and check `isCancelled` before
   * touching anything visible. */
  paint: (track: (task: RenderTask) => void, isCancelled: () => boolean) => Promise<void>;
}

interface Entry extends RenderJob {
  id: number;
  cancelled: boolean;
  task: RenderTask | null;
  resolve: (ok: boolean) => void;
}

/** Dev-only counters, read by the perf check in the browser console (window.__renderStats). */
export const renderStats = { started: 0, painted: 0, skipped: 0, cancelled: 0, maxConcurrent: 0 };
if (import.meta.env.DEV) (window as unknown as { __renderStats: typeof renderStats }).__renderStats = renderStats;

let nextId = 1;
const waiting: Entry[] = [];
let running = 0;

function pump() {
  while (running < CONCURRENCY && waiting.length) {
    waiting.sort((a, b) => a.priority - b.priority);
    const job = waiting.shift()!;
    if (job.cancelled) {
      renderStats.skipped++;
      job.resolve(false);
      continue;
    }
    running++;
    renderStats.started++;
    renderStats.maxConcurrent = Math.max(renderStats.maxConcurrent, running);
    job
      .paint(
        (t) => {
          job.task = t;
          if (job.cancelled) t.cancel();
        },
        () => job.cancelled,
      )
      .then(
        () => {
          if (job.cancelled) renderStats.cancelled++;
          else renderStats.painted++;
          job.resolve(!job.cancelled);
        },
        () => {
          renderStats.cancelled++;
          job.resolve(false);
        },
      )
      .finally(() => {
        running--;
        // Yield to the browser between pages so input and scrolling stay responsive.
        setTimeout(pump, 0);
      });
  }
}

/** Queues a paint. Returns a promise (true = painted) and a cancel function. */
export function scheduleRender(job: RenderJob): { done: Promise<boolean>; cancel: () => void } {
  let entry!: Entry;
  const done = new Promise<boolean>((resolve) => {
    entry = { ...job, id: nextId++, cancelled: false, task: null, resolve };
  });
  waiting.push(entry);
  pump();
  return {
    done,
    cancel: () => {
      entry.cancelled = true;
      entry.task?.cancel();
    },
  };
}
