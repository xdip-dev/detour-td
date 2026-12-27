// Orthogonal silhouettes on a 16 px grid, shared by the toolbar and the HUD.
const paths = {
  route: 'M1 12h3V3h8v6h1V7h1v1h1v1h1v2h-1v1h-1v1h-1v-2h-3V5H6v9H1z',
  random: 'M1 2h10v2h2v2h2v8H5v-2H3v-2H1z M3 4v6h8V4z M5 5h2v2H5z M8 7h2v2H8z',
  daily: 'M4 1h2v2h4V1h2v2h3v12H1V3h3z M3 7v6h10V7z M5 9h3v3H5z',
  link: 'M7 1h7v1h1v7h-2v2h-3V9h2V7h1V3H9v1H7v2H5V3h2zM1 7h2V5h3v2H4v2H3v4h4v-1h2v-2h2v3H9v2H2v-1H1zM5 9h2V7h2V5h2v2H9v2H7v2H5z',
  remove: 'M3 4h3V2h4v2h3v2H3z M4 7h8v7H4z M6 8v5h1V8z M9 8v5h1V8z',
  play: 'M3 1h2v1h2v2h3v2h3v1h2v2h-2v1h-3v2H7v2H5v1H3z',
  pause: 'M3 2h4v12H3z M9 2h4v12H9z',
  restart: 'M1 2h2v2h2V2h7v2h2v2h1v6h-2v2h-2v1H5v-2H3v-2h2v1h6v-2h1V6h-2V5H6v1H5v1h2v2H1z',
  undo: 'M5 2h2v3h5v1h2v2h1v4h-1v2H6v-2h6V8H7v3H5V9H3V7H1V6h2V4h2z',
  table: 'M1 8h3v6H1z M6 2h3v12H6z M11 5h3v9h-3z',
  chevron: 'M1 5h3v2h3v2h2V7h3V5h3v3h-2v2h-3v2H6v-2H3V8H1z',
  close: 'M2 2h3v2h2v2h2V4h2V2h3v3h-2v2h-2v2h2v2h2v3h-3v-2H9v-2H7v2H5v2H2v-3h2V9h2V7H4V5H2z',
  hint: 'M4 1h8v2h2v2h1v6h-1v2h-2v2H4v-2H2v-2H1V5h1V3h2z M7 4v2h2V4z M7 7v5h2V7z',
  cursor: 'M2 1h2v2h3v2h3v2h3v2H9v2h2v3H8v-2H6v-2H5v2H2z',
  flag: 'M2 1h2v1h10v2h-2v3h2v2H4v6H2z',
  crown: 'M1 4h2v2h2v2h1V5h1V3h2v2h1v3h1V6h2V4h2v7H1z M1 12h14v2H1z',
  heart: 'M2 2h4v1h1v1h2V3h1V2h4v2h2v5h-2v2h-2v2h-2v2H6v-2H4v-2H2V9H0V4h2z',
  coin: 'M5 1h6v1h2v2h2v8h-2v2h-2v1H5v-1H3v-2H1V4h2V2h2z',
} as const;

export function Icon({ name, size = 16 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor"
      fillRule="evenodd" shapeRendering="crispEdges" aria-hidden="true">
      <path d={paths[name]} />
      {name === 'heart' && <>
        <path fill="#ffb5a2" d="M2 4h4v2H4v2H2z" />
        <path fill="#b7335d" d="M14 5h2v4h-2v2h-2v2h-2v2H6v-2H4v-2h6V9h2V7h2z" />
      </>}
      {name === 'coin' && <>
        <path fill="#ce6728" d="M13 4h2v8h-2v2h-2v1H5v-1H3v-2h8v-2h2z M7 5h2v6H7z" />
        <path fill="#fff5a9" d="M5 2h6v2H5v2H3V4h2z" />
      </>}
    </svg>
  );
}
