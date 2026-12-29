import type { CSSProperties, ReactNode } from 'react';
import { cellPoint } from '../game/grid';
import type { GridSize } from '../game/grid';

/** Lays an element over a cell, whatever the size the board is displayed at. */
export function cellBox(grid: GridSize, cell: number): CSSProperties {
  const { x, y } = cellPoint(grid, cell);
  return {
    left: `${x / grid.width * 100}%`,
    top: `${y / grid.height * 100}%`,
    width: `${100 / grid.width}%`,
    height: `${100 / grid.height}%`,
  };
}

interface CellNoteProps {
  grid: GridSize;
  cell: number;
  tone: 'good' | 'warn' | 'bad' | 'tip';
  /** Fades out by itself, then calls this; without it, the note stays. */
  onFaded?: () => void;
  children: ReactNode;
}

/** A few words on the cell they are about: above it, or below when it is near the top. */
export function CellNote({ grid, cell, tone, onFaded, children }: CellNoteProps) {
  const { x, y } = cellPoint(grid, cell);
  const below = y < grid.height / 5;
  const style = {
    '--across': `${(x + 0.5) / grid.width * 100}%`,
    [below ? 'top' : 'bottom']: `${(below ? y + 1 : grid.height - y) / grid.height * 100}%`,
  } as CSSProperties;
  return (
    <div className={`cell-note ${tone}${below ? ' is-below' : ''}${onFaded ? ' is-fading' : ''}`} style={style}
      onAnimationEnd={(event) => { if (event.target === event.currentTarget) onFaded?.(); }}>
      {children}
    </div>
  );
}
