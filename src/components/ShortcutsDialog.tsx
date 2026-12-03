import { useEffect, useState } from 'react';
import { OPEN_SHORTCUTS_EVENT } from '../hooks/useKeyboardShortcuts';
import { Icon } from './Icon';
import './CompressModal.css';
import './ShortcutsDialog.css';

const GROUPS: { title: string; rows: [string, string][] }[] = [
  {
    title: 'Tools',
    rows: [
      ['V', 'Select / move'],
      ['E', 'Edit existing text'],
      ['T', 'Add text box'],
      ['I', 'Add image'],
      ['A', 'Annotate'],
      ['Esc', 'Deselect, then back to Select'],
    ],
  },
  {
    title: 'Editing',
    rows: [
      ['Double-click', 'Edit a line of text (any tool)'],
      ['Enter', 'Apply text'],
      ['Shift + Enter', 'New line'],
      ['Arrows', 'Nudge 0.5 pt (Shift: 5 pt)'],
      ['Delete', 'Delete / revert selection'],
      ['Ctrl + Z / Ctrl + Y', 'Undo / redo'],
    ],
  },
  {
    title: 'View & file',
    rows: [
      ['Ctrl + wheel', 'Zoom at pointer'],
      ['Ctrl + + / −', 'Zoom in / out'],
      ['Ctrl + 0', 'Fit width'],
      ['Ctrl + 1', 'Actual size (100%)'],
      ['Ctrl + S', 'Export PDF'],
      ['?', 'This list'],
    ],
  },
];

export function ShortcutsDialog() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_SHORTCUTS_EVENT, show);
    return () => window.removeEventListener(OPEN_SHORTCUTS_EVENT, show);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === '?') {
        e.stopImmediatePropagation();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  if (!open) return null;
  return (
    <div className="compress-modal__overlay" onClick={() => setOpen(false)}>
      <div className="compress-modal shortcuts" role="dialog" aria-modal="true" aria-labelledby="shortcuts-title" onClick={(e) => e.stopPropagation()}>
        <div className="compress-modal__header">
          <h2 id="shortcuts-title">Keyboard shortcuts</h2>
          <button className="compress-modal__close" onClick={() => setOpen(false)} type="button" aria-label="Close" autoFocus>
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className="shortcuts__grid">
          {GROUPS.map((g) => (
            <section key={g.title}>
              <h3>{g.title}</h3>
              <dl>
                {g.rows.map(([k, label]) => (
                  <div key={k} className="shortcuts__row">
                    <dt>
                      <kbd>{k}</kbd>
                    </dt>
                    <dd>{label}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        <p className="compress-modal__hint">On a Mac, use ⌘ instead of Ctrl.</p>
      </div>
    </div>
  );
}
