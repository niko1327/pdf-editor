import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { current, isDraft } from 'immer';
import { toast } from '../lib/toast';
import type {
  AddedImage,
  AddedText,
  Annotation,
  AnnotationKind,
  DocumentEdits,
  FontFamily,
  HistorySnapshot,
  PageMeta,
  RGB,
  SourceFont,
  TextEdit,
  ToolId,
} from '../types';

const MAX_HISTORY = 60;

function emptyEdits(): DocumentEdits {
  return { textEdits: {}, addedTexts: {}, addedImages: {}, annotations: {} };
}

/** Immer hands us Proxy drafts inside a producer; structuredClone can't clone those directly,
 * so unwrap to a plain value with `current()` first. */
function snapshot(pages: PageMeta[], edits: DocumentEdits, revision: number): HistorySnapshot {
  const plainPages = isDraft(pages) ? current(pages) : pages;
  const plainEdits = isDraft(edits) ? current(edits) : edits;
  return { ...structuredClone({ pages: plainPages, edits: plainEdits }), revision };
}

let revisionCounter = 0;
/** Rapid changes to the same thing (typing in a field, dragging a color picker, holding an arrow
 * key) are merged into one undo step instead of flooding the 60-step history. */
let lastCoalesce: { key: string; at: number } | null = null;
const COALESCE_MS = 1200;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const undoAction = () => ({ label: 'Undo', run: () => useDocStore.getState().undo() });

/** Duplicated pages keep their added text, images, annotations and text edits. */
function copyPageEdits(edits: DocumentEdits, fromPageId: string, toPageId: string) {
  for (const key of ['textEdits', 'addedTexts', 'addedImages', 'annotations'] as const) {
    const bucket = edits[key] as Record<string, { id: string; pageId: string }>;
    for (const item of Object.values(bucket)) {
      if (item.pageId !== fromPageId) continue;
      const clone = { ...structuredClone(isDraft(item) ? current(item) : item), id: crypto.randomUUID(), pageId: toPageId };
      bucket[clone.id] = clone;
    }
  }
}

interface DocumentState {
  fileName: string | null;
  originalBytes: ArrayBuffer | null;
  pages: PageMeta[];
  edits: DocumentEdits;

  tool: ToolId;
  zoom: number;
  selectedId: string | null;
  activePageId: string | null;
  selectedPageIds: string[];
  lastClickedPageId: string | null;
  theme: 'light' | 'dark';
  isSaving: boolean;
  isLoading: boolean;
  isDirty: boolean;
  isMerging: boolean;
  /** Fonts embedded in the original PDF, reused by text edits. Not part of undo history. */
  sourceFonts: Record<string, SourceFont>;
  registerSourceFont: (font: SourceFont) => void;

  past: HistorySnapshot[];
  future: HistorySnapshot[];
  /** Current document revision, and the one last exported (isDirty = they differ). */
  revision: number;
  savedRevision: number;
  /** When the document was last exported (ms), or null if never. */
  lastExportedAt: number | null;

  draftText: { fontFamily: FontFamily; fontSize: number; bold: boolean; italic: boolean; color: RGB };
  draftAnnotation: { kind: AnnotationKind; color: RGB; opacity: number; strokeWidth: number };
  setDraftText: (patch: Partial<DocumentState['draftText']>) => void;
  setDraftAnnotation: (patch: Partial<DocumentState['draftAnnotation']>) => void;

  loadDocument: (bytes: ArrayBuffer, fileName: string, pages: PageMeta[]) => void;
  closeDocument: () => void;
  setTool: (tool: ToolId) => void;
  setZoom: (zoom: number) => void;
  setSelected: (id: string | null) => void;
  setActivePage: (id: string | null) => void;
  toggleTheme: () => void;
  setSaving: (v: boolean) => void;
  setMerging: (v: boolean) => void;
  markSaved: () => void;

  commit: (mutate: (draft: { pages: PageMeta[]; edits: DocumentEdits }) => void, coalesceKey?: string) => void;
  undo: () => void;
  redo: () => void;

  upsertTextEdit: (edit: TextEdit) => void;
  removeTextEdit: (id: string) => void;
  updateTextEdit: (id: string, patch: Partial<TextEdit>, coalesceKey?: string) => void;
  addText: (text: AddedText) => void;
  updateAddedText: (id: string, patch: Partial<AddedText>, coalesceKey?: string) => void;
  removeAddedText: (id: string) => void;
  addImage: (image: AddedImage) => void;
  updateAddedImage: (id: string, patch: Partial<AddedImage>, coalesceKey?: string) => void;
  removeAddedImage: (id: string) => void;
  addAnnotation: (a: Annotation) => void;
  updateAnnotation: (id: string, patch: Partial<Annotation>, coalesceKey?: string) => void;
  removeAnnotation: (id: string) => void;

  reorderPages: (fromIndex: number, toIndex: number) => void;
  rotatePage: (pageId: string, deltaDeg: 90 | 180 | 270) => void;
  deletePage: (pageId: string) => void;
  duplicatePage: (pageId: string) => void;
  insertBlankPage: (afterPageId: string | null, width: number, height: number) => void;

  togglePageSelection: (pageId: string, rangeSelect: boolean) => void;
  selectAllPages: () => void;
  clearPageSelection: () => void;
  deleteSelectedPages: () => void;
  rotateSelectedPages: (deltaDeg: 90 | 180 | 270) => void;
  duplicateSelectedPages: () => void;
}

export const useDocStore = create<DocumentState>()(
  immer((set, get) => ({
    fileName: null,
    originalBytes: null,
    pages: [],
    edits: emptyEdits(),

    tool: 'select',
    zoom: 1,
    selectedId: null,
    activePageId: null,
    selectedPageIds: [],
    lastClickedPageId: null,
    theme: (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') as 'light' | 'dark',
    isSaving: false,
    isLoading: false,
    isDirty: false,
    isMerging: false,
    sourceFonts: {},
    registerSourceFont: (font) =>
      set((s) => {
        if (!s.sourceFonts[font.key]) s.sourceFonts[font.key] = font as never;
      }),

    past: [],
    future: [],
    revision: 0,
    savedRevision: 0,
    lastExportedAt: null,

    draftText: { fontFamily: 'Arial', fontSize: 12, bold: false, italic: false, color: { r: 17, g: 17, b: 17 } },
    draftAnnotation: { kind: 'highlight', color: { r: 250, g: 204, b: 21 }, opacity: 0.4, strokeWidth: 2 },
    setDraftText: (patch) => set((s) => { Object.assign(s.draftText, patch); }),
    setDraftAnnotation: (patch) => set((s) => { Object.assign(s.draftAnnotation, patch); }),

    loadDocument: (bytes, fileName, pages) =>
      set((s) => {
        s.fileName = fileName;
        s.originalBytes = bytes;
        s.pages = pages;
        s.sourceFonts = {};
        s.edits = emptyEdits();
        s.past = [];
        s.future = [];
        s.revision = s.savedRevision = ++revisionCounter;
        s.lastExportedAt = null;
        s.selectedId = null;
        s.activePageId = pages[0]?.id ?? null;
        s.selectedPageIds = [];
        s.lastClickedPageId = null;
        s.tool = 'select';
        s.isDirty = false;
      }),

    closeDocument: () =>
      set((s) => {
        s.fileName = null;
        s.originalBytes = null;
        s.pages = [];
        s.sourceFonts = {};
        s.edits = emptyEdits();
        s.past = [];
        s.future = [];
        s.revision = s.savedRevision = ++revisionCounter;
        s.lastExportedAt = null;
        s.selectedId = null;
        s.activePageId = null;
        s.selectedPageIds = [];
        s.lastClickedPageId = null;
        s.isDirty = false;
      }),

    setTool: (tool) =>
      set((s) => {
        s.tool = tool;
        s.selectedId = null;
      }),
    setZoom: (zoom) =>
      set((s) => {
        s.zoom = Math.min(4, Math.max(0.25, zoom));
      }),
    setSelected: (id) =>
      set((s) => {
        s.selectedId = id;
        // Selecting an object on the page takes keyboard focus away from checked pages, so
        // Delete removes the object, not the pages.
        if (id) {
          s.selectedPageIds = [];
          s.lastClickedPageId = null;
        }
      }),
    setActivePage: (id) =>
      set((s) => {
        s.activePageId = id;
      }),
    toggleTheme: () =>
      set((s) => {
        s.theme = s.theme === 'light' ? 'dark' : 'light';
      }),
    setSaving: (v) =>
      set((s) => {
        s.isSaving = v;
      }),
    setMerging: (v) =>
      set((s) => {
        s.isMerging = v;
      }),
    markSaved: () =>
      set((s) => {
        s.savedRevision = s.revision;
        s.isDirty = false;
        s.lastExportedAt = Date.now();
      }),

    commit: (mutate, coalesceKey) =>
      set((s) => {
        const now = Date.now();
        const merge = !!coalesceKey && lastCoalesce?.key === coalesceKey && now - lastCoalesce.at < COALESCE_MS && s.past.length > 0;
        const before = merge ? null : snapshot(s.pages, s.edits, s.revision);
        const draft = { pages: s.pages, edits: s.edits };
        mutate(draft);
        s.pages = draft.pages;
        s.edits = draft.edits;
        if (before) {
          s.past.push(before);
          if (s.past.length > MAX_HISTORY) s.past.shift();
        }
        lastCoalesce = coalesceKey ? { key: coalesceKey, at: now } : null;
        s.future = [];
        s.revision = ++revisionCounter;
        s.isDirty = s.revision !== s.savedRevision;
      }),

    undo: () =>
      set((s) => {
        const prev = s.past.pop();
        if (!prev) return;
        lastCoalesce = null;
        s.future.push(snapshot(s.pages, s.edits, s.revision));
        s.pages = prev.pages;
        s.edits = prev.edits;
        s.revision = prev.revision;
        s.selectedId = null;
        s.isDirty = s.revision !== s.savedRevision;
      }),
    redo: () =>
      set((s) => {
        const next = s.future.pop();
        if (!next) return;
        lastCoalesce = null;
        s.past.push(snapshot(s.pages, s.edits, s.revision));
        s.pages = next.pages;
        s.edits = next.edits;
        s.revision = next.revision;
        s.selectedId = null;
        s.isDirty = s.revision !== s.savedRevision;
      }),

    upsertTextEdit: (edit) => get().commit((d) => { d.edits.textEdits[edit.id] = edit; }),
    removeTextEdit: (id) => {
      get().commit((d) => { delete d.edits.textEdits[id]; });
      toast('Line restored to original', { action: undoAction() });
    },
    updateTextEdit: (id, patch, coalesceKey) =>
      get().commit((d) => {
        const existing = d.edits.textEdits[id];
        if (existing) Object.assign(existing, patch);
      }, coalesceKey),

    addText: (text) => get().commit((d) => { d.edits.addedTexts[text.id] = text; }),
    updateAddedText: (id, patch, coalesceKey) =>
      get().commit((d) => {
        const existing = d.edits.addedTexts[id];
        if (existing) Object.assign(existing, patch);
      }, coalesceKey),
    removeAddedText: (id) => {
      get().commit((d) => { delete d.edits.addedTexts[id]; });
      toast('Text box deleted', { action: undoAction() });
    },

    addImage: (image) => get().commit((d) => { d.edits.addedImages[image.id] = image; }),
    updateAddedImage: (id, patch, coalesceKey) =>
      get().commit((d) => {
        const existing = d.edits.addedImages[id];
        if (existing) Object.assign(existing, patch);
      }, coalesceKey),
    removeAddedImage: (id) => {
      get().commit((d) => { delete d.edits.addedImages[id]; });
      toast('Image deleted', { action: undoAction() });
    },

    addAnnotation: (a) => get().commit((d) => { d.edits.annotations[a.id] = a; }),
    updateAnnotation: (id, patch, coalesceKey) =>
      get().commit((d) => {
        const existing = d.edits.annotations[id];
        if (existing) Object.assign(existing, patch);
      }, coalesceKey),
    removeAnnotation: (id) => {
      get().commit((d) => { delete d.edits.annotations[id]; });
      toast('Annotation deleted', { action: undoAction() });
    },

    reorderPages: (fromIndex, toIndex) =>
      get().commit((d) => {
        const [moved] = d.pages.splice(fromIndex, 1);
        d.pages.splice(toIndex, 0, moved);
      }),
    rotatePage: (pageId, deltaDeg) =>
      get().commit((d) => {
        const page = d.pages.find((p) => p.id === pageId);
        if (page) page.rotation = (((page.rotation + deltaDeg) % 360) + 360) % 360 as 0 | 90 | 180 | 270;
      }),
    deletePage: (pageId) => {
      if (get().pages.length <= 1) {
        toast('A document needs at least one page.', { kind: 'warning' });
        return;
      }
      const num = get().pages.findIndex((p) => p.id === pageId) + 1;
      get().commit((d) => {
        d.pages = d.pages.filter((p) => p.id !== pageId);
      });
      set((s) => {
        s.selectedPageIds = s.selectedPageIds.filter((id) => id !== pageId);
      });
      toast(`Page ${num} deleted`, { action: undoAction() });
    },
    duplicatePage: (pageId) =>
      get().commit((d) => {
        const idx = d.pages.findIndex((p) => p.id === pageId);
        if (idx === -1) return;
        const copy: PageMeta = { ...d.pages[idx], id: crypto.randomUUID() };
        d.pages.splice(idx + 1, 0, copy);
        copyPageEdits(d.edits, pageId, copy.id);
      }),
    insertBlankPage: (afterPageId, width, height) =>
      get().commit((d) => {
        const blank: PageMeta = { id: crypto.randomUUID(), sourceIndex: -1, rotation: 0, width, height };
        if (afterPageId === null) {
          d.pages.unshift(blank);
        } else {
          const idx = d.pages.findIndex((p) => p.id === afterPageId);
          d.pages.splice(idx + 1, 0, blank);
        }
      }),

    togglePageSelection: (pageId, rangeSelect) =>
      set((s) => {
        const ids = s.pages.map((p) => p.id);
        if (rangeSelect && s.lastClickedPageId) {
          const from = ids.indexOf(s.lastClickedPageId);
          const to = ids.indexOf(pageId);
          if (from !== -1 && to !== -1) {
            const [lo, hi] = from < to ? [from, to] : [to, from];
            const rangeIds = ids.slice(lo, hi + 1);
            const set2 = new Set(s.selectedPageIds);
            for (const id of rangeIds) set2.add(id);
            s.selectedPageIds = Array.from(set2);
            s.lastClickedPageId = pageId;
            return;
          }
        }
        if (s.selectedPageIds.includes(pageId)) {
          s.selectedPageIds = s.selectedPageIds.filter((id) => id !== pageId);
        } else {
          s.selectedPageIds.push(pageId);
        }
        s.lastClickedPageId = pageId;
      }),
    selectAllPages: () =>
      set((s) => {
        s.selectedPageIds = s.pages.map((p) => p.id);
      }),
    clearPageSelection: () =>
      set((s) => {
        s.selectedPageIds = [];
        s.lastClickedPageId = null;
      }),
    deleteSelectedPages: () => {
      const ids = new Set(get().selectedPageIds);
      if (ids.size === 0) return;
      if (ids.size >= get().pages.length) {
        toast('A document needs at least one page — keep at least one unchecked.', { kind: 'warning' });
        return;
      }
      get().commit((d) => {
        d.pages = d.pages.filter((p) => !ids.has(p.id));
      });
      set((s) => {
        s.selectedPageIds = [];
        s.lastClickedPageId = null;
      });
      toast(`${plural(ids.size, 'page')} deleted`, { action: undoAction() });
    },
    rotateSelectedPages: (deltaDeg) => {
      const ids = new Set(get().selectedPageIds);
      get().commit((d) => {
        for (const page of d.pages) {
          if (ids.has(page.id)) page.rotation = ((((page.rotation + deltaDeg) % 360) + 360) % 360) as 0 | 90 | 180 | 270;
        }
      });
    },
    duplicateSelectedPages: () => {
      const ids = new Set(get().selectedPageIds);
      get().commit((d) => {
        const next: PageMeta[] = [];
        for (const page of d.pages) {
          next.push(page);
          if (ids.has(page.id)) {
            const copy = { ...page, id: crypto.randomUUID() };
            next.push(copy);
            copyPageEdits(d.edits, page.id, copy.id);
          }
        }
        d.pages = next;
      });
    },
  })),
);
