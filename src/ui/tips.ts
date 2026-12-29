import type { MazeWorld } from '../game/world';
import type { Lesson } from './seen';

/** A message of the first run, shown once: on a tower to upgrade, or about the Shop. */
export type Tip = { readonly id: 'upgrade'; readonly cell: number } | { readonly id: 'shop' };

/** The tip whose time has come, one at a time and only while preparing, when it can be followed. */
export function dueTip(world: MazeWorld, seen: ReadonlySet<Lesson>): Tip | undefined {
  const { phase, wallLimit, towerLimit } = world.stats();
  if (phase !== 'preparation') return undefined;
  if (!seen.has('upgrade')) {
    // After a wave, on the tower that did the most in it.
    const [best] = world.towerViews().filter(tower => tower.damageWave > 0).sort((a, b) => b.damageWave - a.damageWave);
    if (best && world.previewUpgrade(best.cell, 'damage') === 'ok') return { id: 'upgrade', cell: best.cell };
  }
  if (!seen.has('shop')) {
    const { walls, towers } = world.structureCounts;
    const full = walls >= wallLimit || towers >= towerLimit;
    if (full || world.previewBuy('wallPack') === 'ok' || world.previewBuy('towerSlot') === 'ok') return { id: 'shop' };
  }
  return undefined;
}
