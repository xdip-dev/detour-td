import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import { cellAt, cellPoint } from '../game/grid';
import type { MazeWorld, RunStats } from '../game/world';
import { useTexts } from './i18n/LocaleProvider';
import type { BoardControls, BuildTool, CombatSpeed } from '../rendering/mazeScene';

interface Props {
  world: MazeWorld;
  tool: BuildTool | null;
  selected: number | null;
  showRoute: boolean;
  paused: boolean;
  locked: boolean;
  speed: CombatSpeed;
  onEdit: (tool: BuildTool, cell: number) => void;
  onStats: (stats: RunStats) => void;
  /** Must not change between renders: a new one mounts the board again. */
  onReady?: () => void;
}

export function MazeBoard({ world, tool, selected, showRoute, paused, locked, speed, onEdit, onStats, onReady }: Props) {
  const t = useTexts();
  const parent = useRef<HTMLDivElement>(null);
  const controls = useRef<BoardControls>({ hover: null, selected, tool, showRoute, paused, speed });
  const selection = useRef(0);
  const [loading, setLoading] = useState('loading');
  const { map } = world;

  useEffect(() => {
    controls.current = { ...controls.current, tool, selected, showRoute, paused, speed };
  }, [tool, selected, showRoute, paused, speed]);

  useEffect(() => {
    let disposed = false;
    const game = import('../rendering/mazeScene').then(({ mountMaze }) => {
      if (disposed || !parent.current) return;
      const mounted = mountMaze(parent.current, world, () => controls.current, onStats, onReady);
      setLoading('ready');
      return mounted;
    }).catch(() => {
      if (!disposed) setLoading('error');
    });
    return () => {
      disposed = true;
      void game.then((mounted) => mounted?.destroy(true));
    };
  }, [world, onStats, onReady]);

  function pointToCell(event: MouseEvent<HTMLDivElement>): number | null {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) * map.width / rect.width);
    const y = Math.floor((event.clientY - rect.top) * map.height / rect.height);
    return x >= 0 && x < map.width && y >= 0 && y < map.height ? cellAt(map, x, y) : null;
  }

  function hover(cell: number | null) {
    controls.current = { ...controls.current, hover: cell };
    if (cell !== null) selection.current = cell;
  }

  // Selecting only inspects, so it stays available while edits are locked.
  function usable(mode: BuildTool): boolean {
    return !locked || mode === 'select';
  }

  function edit(event: MouseEvent<HTMLDivElement>, mode: BuildTool) {
    const cell = pointToCell(event);
    if (usable(mode) && cell !== null) {
      hover(cell);
      onEdit(mode, cell);
    }
  }

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    let { x, y } = cellPoint(map, selection.current);
    switch (event.key) {
      case 'ArrowLeft': x = Math.max(0, x - 1); break;
      case 'ArrowRight': x = Math.min(map.width - 1, x + 1); break;
      case 'ArrowUp': y = Math.max(0, y - 1); break;
      case 'ArrowDown': y = Math.min(map.height - 1, y + 1); break;
      case 'Enter':
      case ' ':
        if (tool !== null && usable(tool) && (tool !== 'break-rock' || !event.repeat)) onEdit(tool, selection.current);
        break;
      default: return;
    }
    event.preventDefault();
    hover(cellAt(map, x, y));
  }

  return (
    <div className="maze-canvas" style={{ aspectRatio: `${map.width} / ${map.height}` }}
      ref={parent} tabIndex={0} role="group" aria-label={t.gridLabel} aria-describedby="grid-instructions"
      onKeyDown={handleKey} onFocus={() => {
        if (parent.current?.matches(':focus-visible')) hover(selection.current);
      }} onBlur={() => hover(null)}
      onPointerMove={(event) => hover(pointToCell(event))} onPointerLeave={() => hover(null)}
      onClick={(event) => {
        if (tool !== null) edit(event, tool);
      }} onContextMenu={(event) => {
        event.preventDefault();
        edit(event, 'remove');
      }}>
      {loading !== 'ready' && (
        <p className="maze-loading" role="status">{loading === 'error' ? t.mapError : t.mapLoading}</p>
      )}
    </div>
  );
}
