const PATHS: Record<string, string> = {
  cursor: 'M4 3l14 6.2-5.8 1.9L10 17z',
  edit: 'M13.5 3.5l3 3L6 17l-3.6 1L3.4 14.4z M11.7 5.3l3 3',
  text: 'M4 4h12 M10 4v13',
  image: 'M3 4.5h14v11H3z M6.2 9.6a1.5 1.5 0 100-3 1.5 1.5 0 000 3z M3 13.5l4.3-4 3 2.8 2.8-3.2L17 13.5',
  highlight: 'M4 14.5l7-7 2.5 2.5-7 7H4z M10.2 5.7l3.5-3.5 2.6 2.6-3.5 3.5',
  undo: 'M6 5L3 8l3 3 M3 8h8.5a4.5 4.5 0 010 9H10',
  redo: 'M14 5l3 3-3 3 M17 8H8.5a4.5 4.5 0 000 9H10',
  save: 'M4 3h10l3 3v11H4z M7 3v5h6V3 M6 17v-5h8v5',
  sun: 'M10 6.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7z M10 2v2 M10 16v2 M4.2 4.2l1.4 1.4 M14.4 14.4l1.4 1.4 M2 10h2 M16 10h2 M4.2 15.8l1.4-1.4 M14.4 5.6l1.4-1.4',
  moon: 'M16.5 12.3A6.5 6.5 0 017.7 3.5 6.5 6.5 0 1016.5 12.3z',
  plus: 'M10 4v12 M4 10h12',
  minus: 'M4 10h12',
  rotate: 'M15.5 8A5.5 5.5 0 105 10.2 M15.5 4v4h-4',
  trash: 'M4.5 5.5h11 M8 5.5V4h4v1.5 M5.5 5.5l.6 10h7.8l.6-10',
  duplicate: 'M6.5 6.5h9v9h-9z M4.5 4.5h9v2h-7v7h-2z',
  insert: 'M4 6h12 M4 10h8 M4 14h5 M15 12v5 M12.5 14.5h5',
  chevronDown: 'M5 7.5l5 5 5-5',
  close: 'M5 5l10 10 M15 5L5 15',
  shapes: 'M4 14.5h5v-5H4z M13 5a3.5 3.5 0 110 7 3.5 3.5 0 010-7z',
  draw: 'M3.5 15.5c2-4 3-9 5-9s1 6 3 6 2-5.5 5-5.5',
  layers: 'M10 3l7 3.6-7 3.6-7-3.6z M3 10.6l7 3.6 7-3.6 M3 14.2l7 3.6 7-3.6',
  check: 'M4 10.5l4 4 8-9',
  compress: 'M3 7.5V3.5h4 M17 7.5V3.5h-4 M3 12.5v4h4 M17 12.5v4h-4 M8 8L4 4 M12 8l4-4 M8 12l-4 4 M12 12l4 4',
  spinner: 'M10 3a7 7 0 017 7',
};

export function Icon({ name, size = 18 }: { name: keyof typeof PATHS | string; size?: number }) {
  const d = PATHS[name];
  if (!d) return null;
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d={d} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
