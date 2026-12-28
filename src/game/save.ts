import { WAVES } from './config';
import type { Wave } from './config';
import type { MazeMap } from './grid';
import { MazeWorld } from './world';
import type { PlayedCommand, RunStats } from './world';

/** Where a run stands, as the player sees it. */
export type Progress = Pick<RunStats, 'phase' | 'tier' | 'wave' | 'lives' | 'gold'>;

/**
 * A run told by what the player did, never by what they own: loading it plays it again under
 * the current rules. Editing a save therefore grants no gold, life or palier that these rules
 * would not, and a run that a balance change would have turned out differently is refused.
 */
export interface SavedRun {
  readonly commands: readonly PlayedCommand[];
  /** Tick reached, possibly in the middle of a wave. */
  readonly ticks: number;
  /** Announced before the run is played again, which must then lead exactly there. */
  readonly progress: Progress;
}

function progressOf(world: MazeWorld): Progress {
  const { phase, tier, wave, lives, gold } = world.stats();
  return { phase, tier, wave, lives, gold };
}

/** Works at any moment, but only for a run that began on the first wave (see `customStart`). */
export function saveRun(world: MazeWorld): SavedRun {
  return { commands: [...world.commands], ticks: world.ticks, progress: progressOf(world) };
}

/** Ticks played between two yields: a few milliseconds at most, even on a slow phone. */
const YIELD_TICKS = 100;

/**
 * Plays a saved run again on its map; returns undefined when the rules do not lead where it claims to be.
 * A long run takes seconds, so it yields along the way the share played so far: the caller chooses
 * when to go on, or drops it.
 */
export function* replayRun(map: MazeMap, run: SavedRun, waves: readonly Wave[] = WAVES): Generator<number, MazeWorld | undefined> {
  const world = new MazeWorld(map, waves);

  /** Steps up to a tick; false when it cannot be reached, since time only passes during a wave. */
  function* playUntil(tick: number): Generator<number, boolean> {
    while (world.ticks < tick) {
      const before = world.ticks;
      world.step();
      if (world.ticks === before) return false;
      if (world.ticks % YIELD_TICKS === 0) yield world.ticks / run.ticks;
    }
    return world.ticks === tick;
  }

  try {
    for (const { tick, command } of run.commands) {
      if (!(yield* playUntil(tick))) return undefined;
      const result = world.dispatch(command);
      if (result !== true && result !== 'ok') return undefined;
    }
    if (!(yield* playUntil(run.ticks))) return undefined;
    const reached = progressOf(world);
    return (Object.keys(reached) as (keyof Progress)[]).every(key => reached[key] === run.progress[key]) ? world : undefined;
  } catch {
    // A save edited by hand can hold anything, even what the simulation trips over.
    return undefined;
  }
}
