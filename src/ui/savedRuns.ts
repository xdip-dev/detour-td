import type { RunTrace } from '../analytics/telemetry';
import type { SavedRun } from '../game/save';

/** A run as the browser keeps it. */
export interface StoredRun extends SavedRun {
  /** Only when the player agreed to be measured. The game itself never reads it. */
  readonly trace?: RunTrace;
}

const PREFIX = 'detour-td:run:';

// Storage access throws when the browser blocks it or runs out of room; the run then lasts for the visit only.

/** The unfinished run left on a seed. Its figures can be shown, but only `replayRun` tells if it holds. */
export function readRun(seed: string): StoredRun | undefined {
  try {
    const run = JSON.parse(window.localStorage.getItem(PREFIX + seed) ?? 'null') as StoredRun | null;
    if (!run) return undefined;
    const { tier, wave, lives, gold } = run.progress;
    return [tier, wave, lives, gold].every(Number.isFinite) ? run : undefined;
  } catch {
    return undefined;
  }
}

export function writeRun(seed: string, run: StoredRun): void {
  try {
    window.localStorage.setItem(PREFIX + seed, JSON.stringify(run));
  } catch { /* storage blocked or full */ }
}

export function forgetRun(seed: string): void {
  try {
    window.localStorage.removeItem(PREFIX + seed);
  } catch { /* storage blocked */ }
}
