import { describe, expect, it } from 'vitest';
import { GameTelemetry } from '../src/analytics/telemetry';
import { ECONOMY, GAME, SHOP, SHOP_ITEMS, SPECIES } from '../src/game/config';
import type { ShopItem, SpeciesId, Wave } from '../src/game/config';
import type { MazeMap } from '../src/game/grid';
import { MazeWorld } from '../src/game/world';
import { devStart } from '../src/ui/devStart';

const MAP: MazeMap = { width: 20, height: 3, seed: 'test', terrain: new Set(), spawn: 0, checkpoints: [17, 18, 19], exit: 39 };
const FREE_CELL = 45;
const species = Object.keys(SPECIES)[0] as SpeciesId;
const WAVES: readonly Wave[] = [1, 2, 3].map(count => ({ groups: [{ species, count, startTick: 0, intervalTicks: 10 }] }));

/** Really plays every wave before the given one, spending nothing. */
function played(tier: number, wave: number): MazeWorld {
  const world = new MazeWorld(MAP, WAVES);
  (world as unknown as { lives: number }).lives = 1_000_000;
  while (world.stats().tier < tier || world.stats().wave < wave - 1) {
    if (world.dispatch({ type: 'next-tier' })) continue;
    expect(world.dispatch({ type: 'start-wave' })).toBe(true);
    for (let i = 0; i < 30000 && world.stats().phase === 'wave'; i++) world.step();
    expect(world.stats().phase).not.toBe('wave');
  }
  return world;
}

describe('starting on a later wave', () => {
  it('matches a run that really got there without spending anything', () => {
    for (const [tier, wave] of [[1, 1], [1, 3], [2, 1], [3, 2]] as const) {
      const real = played(tier, wave).stats();
      const { phase, completed, gold, towerLimit } = real;
      expect(new MazeWorld(MAP, WAVES, { tier, wave }).stats())
        .toMatchObject({ tier, wave: wave - 1, phase, completed, gold, towerLimit, lives: GAME.startingLives });
    }
  });

  it('keeps the shop stock of the skipped paliers on sale, then restocks as usual', () => {
    const tier = 3;
    const world = new MazeWorld(MAP, WAVES, { tier, wave: WAVES.length, lives: 1_000 });
    for (const item of Object.keys(SHOP) as ShopItem[]) {
      // An item sold once per run has its single stock, whatever was skipped.
      expect(world.stats().shopStock[item]).toBe((SHOP_ITEMS[item].oncePerRun ? 1 : tier) * SHOP[item].stock);
    }
    world.dispatch({ type: 'start-wave' });
    for (let i = 0; i < 30000 && world.stats().phase === 'wave'; i++) world.step();
    expect(world.dispatch({ type: 'next-tier' })).toBe(true);
    for (const item of Object.keys(SHOP) as ShopItem[]) {
      expect(world.stats().shopStock[item]).toBe(SHOP[item].stock);
    }
  });

  it('comes back to the same start on restart', () => {
    const world = new MazeWorld(MAP, WAVES, { tier: 2, wave: 2, lives: 7 });
    const before = world.stats();
    expect(before.lives).toBe(7);
    expect(world.dispatch({ type: 'place', cell: FREE_CELL, tower: 'long' })).toBe('ok');
    expect(world.stats().gold).toBe(before.gold - ECONOMY.towerCost);
    world.dispatch({ type: 'start-wave' });
    world.dispatch({ type: 'restart-waves' });
    expect(world.stats()).toEqual(before);
  });

  it('refuses a start that does not exist', () => {
    for (const start of [{ tier: 0, wave: 1 }, { tier: 1, wave: 0 }, { tier: 1, wave: WAVES.length + 1 }, { tier: 1.5, wave: 1 }, { tier: 1, wave: 1, lives: 0 }]) {
      expect(() => new MazeWorld(MAP, WAVES, start)).toThrow(RangeError);
    }
  });

  it('sends nothing to telemetry, even from the first wave', () => {
    const events: unknown[] = [];
    const telemetry = new GameTelemetry({ sink: event => events.push(event), now: () => 0, newId: () => 'id', gameVersion: 'test', environment: 'development' });
    const launch = (world: MazeWorld) => {
      telemetry.mapReady(world);
      world.dispatch({ type: 'start-wave' });
      telemetry.waveLaunched(world);
    };
    launch(new MazeWorld(MAP, WAVES, { tier: 1, wave: 1, lives: 60 }));
    expect(events).toEqual([]);
    launch(new MazeWorld(MAP, WAVES));
    expect(events).not.toEqual([]);
  });
});

describe('start read from the URL', () => {
  const read = (query: string) => devStart(new URLSearchParams(query), WAVES.length);

  it('is absent from a normal link', () => {
    expect(read('seed=S54')).toBeUndefined();
    expect(read('tier=abc&wave=-2&lives=')).toBeUndefined();
  });

  it('fills in what is missing and stays within the waves', () => {
    expect(read('seed=S54&tier=2&wave=3')).toEqual({ tier: 2, wave: 3 });
    expect(read('tier=2')).toEqual({ tier: 2, wave: 1 });
    expect(read('lives=60')).toEqual({ tier: 1, wave: 1, lives: 60 });
    expect(read('wave=999')).toEqual({ tier: 1, wave: WAVES.length });
  });
});
