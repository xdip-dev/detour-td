import { afterEach, describe, expect, it, vi } from 'vitest';
import { ECONOMY, LIMITS, SHOP } from '../src/game/config';
import type { Wave } from '../src/game/config';
import type { MazeMap } from '../src/game/grid';
import { MazeWorld } from '../src/game/world';
import { forgetSeen, markSeen, seenLessons } from '../src/ui/seen';
import type { Lesson } from '../src/ui/seen';
import { dueTip } from '../src/ui/tips';
import { PLAIN, stepUntil } from './helpers';

// A straight corridor along the top; every row below is free to build on.
const MAP: MazeMap = { width: 20, height: 4, seed: 'test', terrain: new Set(), spawn: 0, checkpoints: [5, 10, 15], exit: 19 };
const BESIDE_ROUTE = MAP.width + 5;
const FAR_CORNER = 3 * MAP.width;
const WAVES: readonly Wave[] = [1, 2].map(() => ({ groups: [{ species: PLAIN, count: 1, startTick: 0, intervalTicks: 0 }] }));

/** A purse of any size: what matters here is what it can pay for. */
function withGold(world: MazeWorld, gold: number): MazeWorld {
  (world as unknown as { gold: number }).gold = gold;
  return world;
}

function playWave(world: MazeWorld): void {
  expect(world.dispatch({ type: 'start-wave' })).toBe(true);
  stepUntil(world, () => world.stats().phase !== 'wave');
}

const seen = (...lessons: Lesson[]) => new Set(lessons);

describe('tips of the first run', () => {
  it('points at the tower that did the most, once a wave is over', () => {
    const world = withGold(new MazeWorld(MAP, WAVES), 2 * ECONOMY.towerCost);
    world.dispatch({ type: 'place', cell: FAR_CORNER, tower: 'short' });
    world.dispatch({ type: 'place', cell: BESIDE_ROUTE, tower: 'long' });
    expect(dueTip(world, seen())).toBeUndefined();
    world.dispatch({ type: 'start-wave' });
    stepUntil(world, () => world.stats().damage > 0);
    expect(dueTip(world, seen())).toBeUndefined();
    stepUntil(world, () => world.stats().phase !== 'wave');
    expect(dueTip(world, seen())).toEqual({ id: 'upgrade', cell: BESIDE_ROUTE });
    // It says what to do with the gold: no use without any.
    expect(dueTip(withGold(world, 0), seen())).toBeUndefined();
  });

  it('has nothing to point at when no tower fought', () => {
    const world = withGold(new MazeWorld(MAP, WAVES), ECONOMY.towerCost);
    playWave(world);
    world.dispatch({ type: 'place', cell: BESIDE_ROUTE, tower: 'long' });
    expect(dueTip(world, seen('shop'))).toBeUndefined();
  });

  it('mentions the Shop as soon as it sells something affordable, or a limit is reached', () => {
    const cheapest = Math.min(SHOP.wallPack.cost, SHOP.towerSlot.cost);
    expect(dueTip(withGold(new MazeWorld(MAP, WAVES), cheapest - 1), seen())).toBeUndefined();
    expect(dueTip(withGold(new MazeWorld(MAP, WAVES), cheapest), seen())).toEqual({ id: 'shop' });

    const full = withGold(new MazeWorld(MAP, WAVES), LIMITS.walls * ECONOMY.wallCost);
    for (let i = 0; i < LIMITS.walls; i++) {
      expect(dueTip(full, seen())).toBeUndefined();
      expect(full.dispatch({ type: 'place', cell: MAP.width + i })).toBe('ok');
    }
    expect(dueTip(full, seen())).toEqual({ id: 'shop' });
  });

  it('gives one tip at a time, and never one already seen', () => {
    const world = withGold(new MazeWorld(MAP, WAVES), ECONOMY.towerCost + SHOP.wallPack.cost + SHOP.towerSlot.cost);
    world.dispatch({ type: 'place', cell: BESIDE_ROUTE, tower: 'long' });
    playWave(world);
    expect(dueTip(world, seen())?.id).toBe('upgrade');
    expect(dueTip(world, seen('upgrade'))?.id).toBe('shop');
    expect(dueTip(world, seen('upgrade', 'shop'))).toBeUndefined();
  });
});

describe('what was already seen', () => {
  function browser(storage: Partial<Storage>) {
    vi.stubGlobal('window', { localStorage: storage });
  }

  afterEach(() => {
    forgetSeen();
    vi.unstubAllGlobals();
  });

  it('is remembered in the browser, until it is forgotten', () => {
    const entries = new Map<string, string>([['detour-td:run:A', 'kept']]);
    browser({
      getItem: key => entries.get(key) ?? null,
      setItem: (key, value) => { entries.set(key, value); },
      removeItem: key => { entries.delete(key); },
    });
    expect(seenLessons()).toEqual(seen());
    markSeen('tutorial');
    expect(entries.size).toBe(2);
    expect(seenLessons()).toEqual(seen('tutorial'));
    forgetSeen();
    expect(seenLessons()).toEqual(seen());
    expect([...entries]).toEqual([['detour-td:run:A', 'kept']]);
  });

  it('lasts for the visit when the browser blocks its storage', () => {
    const refuse = () => { throw new Error('denied'); };
    browser({ getItem: refuse, setItem: refuse, removeItem: refuse });
    expect(seenLessons()).toEqual(seen());
    markSeen('shop');
    expect(seenLessons()).toEqual(seen('shop'));
    forgetSeen();
    expect(seenLessons()).toEqual(seen());
  });
});
