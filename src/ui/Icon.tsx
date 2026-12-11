const paths = {
  maze: 'M8 19H4V5h16v14h-5V10h-5v5h2',
  grid: 'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18',
  route: 'M3 18h5V6h8v8h5m-3-3 3 3-3 3',
  random: 'M3 7h3c5 0 5 10 10 10h5m-3-3 3 3-3 3M3 17h3c2 0 3-2 4-4m3-4c1-1 2-2 3-2h5m-3-3 3 3-3 3',
  link: 'M10 13a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1m2 6a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  block: 'M4 4h16v16H4zM4 9h16M4 15h16M9 4v5m6 0v6m-6 0v5',
  remove: 'm4 13 9-9a2 2 0 0 1 3 0l4 4a2 2 0 0 1 0 3l-9 9H9l-5-5a1 1 0 0 1 0-2zm4-4 7 7m-4 4h10',
  play: 'm8 5 12 7-12 7z',
  pause: 'M9 5H6v14h3zm9 0h-3v14h3z',
  restart: 'M3 4v6h6M3.5 10a8.5 8.5 0 1 1 1.2 7',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  table: 'M4 5h16v14H4zM4 10h16M4 15h16M10 10v9',
  chevron: 'm6 9 6 6 6-6',
  close: 'M6 6l12 12M18 6 6 18',
  hint:'M12 11v5m0-8h.01M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18Z',
} as const;

export function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
