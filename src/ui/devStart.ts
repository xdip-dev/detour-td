import type { RunStart } from '../game/world';

/**
 * Reads `tier`, `wave` and `lives` from the URL; undefined when none is there. A missing or
 * unusable value falls back to a normal start, and a wave past the last one to the last.
 */
export function devStart(params: URLSearchParams, waveCount: number): RunStart | undefined {
  const read = (name: string) => {
    const value = Number(params.get(name));
    return Number.isSafeInteger(value) && value >= 1 ? value : undefined;
  };
  const tier = read('tier');
  const wave = read('wave');
  const lives = read('lives');
  if (tier === undefined && wave === undefined && lives === undefined) return undefined;
  return { tier: tier ?? 1, wave: Math.min(wave ?? 1, waveCount), lives };
}
