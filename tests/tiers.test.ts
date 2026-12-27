import { describe, expect, it } from 'vitest';
import { ECONOMY, LIMITS, MODIFIERS, SHOP, SPECIES, TIERS, tierHpFactor, waveReward, waveSchedule } from '../src/game/config';
import type { ModifierId, SpeciesId, Wave } from '../src/game/config';
import type { MazeMap } from '../src/game/grid';
import { createMonster, monsterStats, respawnHp } from '../src/game/monster';
import { MazeWorld } from '../src/game/world';

// Three rows: the route runs along row 0, rows 1 and 2 are free to build on.
function map(length = 80): MazeMap {
  return { width: length, height: 3, seed: 'test', terrain: new Set([length * 3 - 1]),
    spawn: 0, checkpoints: [length - 3, length - 2, length - 1], exit: length * 2 - 1 };
}
const ROW_2 = 160;

// Rule tests play waves of their own, with two distinct species so the wave order shows.
const UNARMORED = (Object.keys(SPECIES) as SpeciesId[]).filter(species => (SPECIES[species].armor ?? 0) === 0);
const [FIRST, SECOND] = UNARMORED;
const TEST_WAVES: readonly Wave[] = [
  { groups: [{ species: FIRST, count: 2, startTick: 0, intervalTicks: 10 }] },
  { groups: [{ species: SECOND, count: 1, startTick: 0, intervalTicks: 0 }] },
];
const TIERS_PLAYED = 4;

type Internals = { lives: number; gold: number };
function state(world: MazeWorld) { return world as unknown as Internals; }

/** A run that survives any number of undefended waves. */
function survivor(gold = 0): MazeWorld {
  const world = new MazeWorld(map(), TEST_WAVES);
  state(world).lives = 1_000_000;
  state(world).gold = gold;
  return world;
}

/** Plays one wave to its end and returns each monster as it first appeared. */
function playWave(world: MazeWorld): { species: SpeciesId; maxHp: number }[] {
  expect(world.dispatch({ type: 'start-wave' })).toBe(true);
  const seen = new Map<number, { species: SpeciesId; maxHp: number }>();
  for (let i = 0; i < 30000 && world.stats().phase === 'wave'; i++) {
    world.step();
    for (const enemy of world.enemyViews()) {
      if (!seen.has(enemy.id)) seen.set(enemy.id, { species: enemy.species, maxHp: enemy.maxHp });
    }
  }
  expect(world.stats().phase).not.toBe('wave');
  return [...seen.values()];
}

/** Plays every wave of the current palier, which must end cleared. */
function clearTier(world: MazeWorld): { species: SpeciesId; maxHp: number }[] {
  const spawned = TEST_WAVES.flatMap(() => playWave(world));
  expect(world.stats().phase).toBe('victory');
  return spawned;
}

describe('paliers', () => {
  it('gets harder on every palier, starting from the base game', () => {
    expect(TIERS.hpGrowth).toBeGreaterThan(1);
    expect(tierHpFactor(1)).toBe(1);
    // The first step up has a factor of its own; every later one is the same.
    expect(tierHpFactor(2)).toBeCloseTo(TIERS.firstStep * TIERS.hpGrowth);
    for (let tier = 2; tier < TIERS_PLAYED; tier++) {
      expect(tierHpFactor(tier + 1) / tierHpFactor(tier)).toBeCloseTo(TIERS.hpGrowth);
    }
  });

  it('pays more for every wave on every palier, the last one of a palier at its own rate', () => {
    expect(waveReward(1)).toBe(ECONOMY.waveReward);
    const world = survivor();
    for (let tier = 1; tier <= TIERS_PLAYED; tier++) {
      expect(waveReward(tier)).toBe(Math.round(ECONOMY.waveReward * ECONOMY.waveRewardGrowth ** (tier - 1)));
      for (let wave = 0; wave < TEST_WAVES.length; wave++) {
        const { gold } = world.stats();
        playWave(world);
        expect(world.stats().gold - gold).toBe(waveReward(tier));
      }
      world.dispatch({ type: 'next-tier' });
    }
  });

  it('multiplies only the health of every monster by the palier factor, modifiers included', () => {
    const modifiers = Object.keys(MODIFIERS) as ModifierId[];
    const modifierHp = modifiers.reduce((f, id) => f * (MODIFIERS[id].effect(MODIFIERS[id].power).hpFactor ?? 1), 1);
    for (const species of Object.keys(SPECIES) as SpeciesId[]) {
      for (const [spec, factor] of [[{ species }, 1], [{ species, modifiers }, modifierHp]] as const) {
        const base = monsterStats(spec);
        for (let tier = 1; tier <= TIERS_PLAYED; tier++) {
          const tiered = monsterStats(spec, tier);
          expect(tiered.hp).toBe(Math.ceil(SPECIES[species].hp * factor * tierHpFactor(tier)));
          expect({ ...tiered, hp: 0 }).toEqual({ ...base, hp: 0 });
        }
      }
    }
  });

  it('respawns a monster stronger from its palier health', () => {
    const tier = 2;
    const monster = createMonster(0, { species: FIRST }, 0, { x: 0, y: 0 }, tier);
    const { hp } = monsterStats({ species: FIRST }, tier);
    expect(monster.maxHp).toBe(hp);
    expect(monster.takeDamage({ damage: hp }).killed).toBe(true);
    monster.respawn();
    expect(monster.maxHp).toBe(respawnHp(hp, 1));
  });

  it('ends a palier in victory once its waves are cleared, and only then lets the run go on', () => {
    const world = survivor(ECONOMY.towerCost);
    expect(world.dispatch({ type: 'place', cell: ROW_2, tower: 'long' })).toBe('ok');
    expect(world.dispatch({ type: 'next-tier' })).toBe(false);
    expect(world.dispatch({ type: 'start-wave' })).toBe(true);
    expect(world.dispatch({ type: 'next-tier' })).toBe(false);
    for (let i = 0; i < 30000 && world.stats().phase === 'wave'; i++) world.step();
    expect(world.stats()).toMatchObject({ phase: 'preparation', tier: 1, wave: 1 });
    expect(world.dispatch({ type: 'next-tier' })).toBe(false);
    playWave(world);
    expect(world.stats()).toMatchObject({ phase: 'victory', tier: 1, wave: TEST_WAVES.length, completed: TEST_WAVES.length });

    // A cleared palier waits for the player: no wave, edit or purchase until they go on.
    const cleared = world.stats();
    expect(world.dispatch({ type: 'start-wave' })).toBe(false);
    expect(world.dispatch({ type: 'place', cell: ROW_2 + 1 })).toBe('locked');
    expect(world.dispatch({ type: 'buy', item: 'towerSlot' })).toBe('locked');
    expect(world.stats()).toEqual(cleared);

    // Going on keeps everything built and earned; only the palier, its waves and the shop change.
    const terrain = world.map;
    const obstacles = [...world.obstacles];
    expect(world.dispatch({ type: 'next-tier' })).toBe(true);
    expect(world.stats()).toEqual({ ...cleared, phase: 'preparation', tier: 2, wave: 0 });
    expect(world.map).toBe(terrain);
    expect([...world.obstacles]).toEqual(obstacles);
    expect(world.towerAt(ROW_2)).toBe('long');
    expect(world.dispatch({ type: 'next-tier' })).toBe(false);
  });

  it('replays the same waves in the same order on every palier, with no last palier', () => {
    const world = survivor();
    const expected = (tier: number) => TEST_WAVES.flatMap(waveSchedule).map(spawn => ({ species: spawn.species, maxHp: monsterStats(spawn, tier).hp }));
    for (let tier = 1; tier <= TIERS_PLAYED; tier++) {
      expect(world.stats().tier).toBe(tier);
      expect(clearTier(world)).toEqual(expected(tier));
      expect(world.stats().completed).toBe(tier * TEST_WAVES.length);
      expect(world.dispatch({ type: 'next-tier' })).toBe(true);
    }
    // Restarting goes back to the first palier.
    world.dispatch({ type: 'restart-waves' });
    expect(world.stats()).toMatchObject({ tier: 1, wave: 0, completed: 0, phase: 'preparation' });
  });

  it('ends the run on a defeat at any palier, without a way to go on', () => {
    const world = survivor();
    clearTier(world);
    world.dispatch({ type: 'next-tier' });
    state(world).lives = 1;
    playWave(world);
    expect(world.stats()).toMatchObject({ phase: 'defeat', tier: 2, lives: 0 });
    expect(world.dispatch({ type: 'next-tier' })).toBe(false);
    expect(world.dispatch({ type: 'start-wave' })).toBe(false);
  });
});

describe('shop', () => {
  /** Fills the tower limit on row 2 and returns the next free cell. */
  function fillTowers(world: MazeWorld, from = ROW_2): number {
    let cell = from;
    while (world.structureCounts.towers < world.towerLimit) {
      expect(world.dispatch({ type: 'place', cell: cell++, tower: 'dual' })).toBe('ok');
    }
    return cell;
  }

  it('sells tower slots within the palier stock, each raising the tower limit by one', () => {
    const { cost, stock } = SHOP.towerSlot;
    const world = survivor(stock * cost + (LIMITS.towers + stock) * ECONOMY.towerCost);
    expect(world.stats()).toMatchObject({ towerLimit: LIMITS.towers, shopStock: { towerSlot: stock } });
    let free = fillTowers(world);
    expect(world.dispatch({ type: 'place', cell: free, tower: 'dual' })).toBe('limit');

    for (let bought = 1; bought <= stock; bought++) {
      const gold = world.stats().gold;
      expect(world.previewBuy('towerSlot')).toBe('ok');
      expect(world.dispatch({ type: 'buy', item: 'towerSlot' })).toBe('ok');
      expect(world.stats()).toMatchObject({ gold: gold - cost, towerLimit: LIMITS.towers + bought, shopStock: { towerSlot: stock - bought } });
      free = fillTowers(world, free);
      expect(world.dispatch({ type: 'place', cell: free, tower: 'dual' })).toBe('limit');
    }

    const soldOut = world.stats();
    expect(world.previewBuy('towerSlot')).toBe('sold-out');
    expect(world.dispatch({ type: 'buy', item: 'towerSlot' })).toBe('sold-out');
    expect(world.stats()).toEqual(soldOut);
  });

  it('refuses a slot without enough gold or during a wave, and changes nothing', () => {
    const { cost } = SHOP.towerSlot;
    const poor = survivor(cost - 1);
    expect(poor.dispatch({ type: 'buy', item: 'towerSlot' })).toBe('gold');
    expect(poor.stats()).toEqual(survivor(cost - 1).stats());

    const busy = survivor(cost);
    busy.dispatch({ type: 'start-wave' });
    const before = busy.stats();
    expect(busy.previewBuy('towerSlot')).toBe('locked');
    expect(busy.dispatch({ type: 'buy', item: 'towerSlot' })).toBe('locked');
    expect(busy.stats()).toEqual(before);
  });

  it('restocks every palier to the same stock, without carrying over what was not bought', () => {
    const { cost, stock } = SHOP.towerSlot;
    // One run buys its whole stock on palier 1, the other buys nothing.
    const buyer = survivor(stock * cost);
    for (let i = 0; i < stock; i++) expect(buyer.dispatch({ type: 'buy', item: 'towerSlot' })).toBe('ok');
    const saver = survivor(stock * cost);
    for (const world of [buyer, saver]) {
      clearTier(world);
      const limit = world.towerLimit;
      world.dispatch({ type: 'next-tier' });
      expect(world.stats()).toMatchObject({ tier: 2, towerLimit: limit, shopStock: { towerSlot: stock } });
    }
    expect(buyer.towerLimit).toBe(LIMITS.towers + stock);
    expect(saver.towerLimit).toBe(LIMITS.towers);
  });

  it('takes the bought slots back on restart', () => {
    const { cost, stock } = SHOP.towerSlot;
    const world = survivor(cost);
    expect(world.dispatch({ type: 'buy', item: 'towerSlot' })).toBe('ok');
    world.dispatch({ type: 'restart-waves' });
    expect(world.stats()).toMatchObject({ towerLimit: LIMITS.towers, shopStock: { towerSlot: stock }, tier: 1 });
    expect(world.stats()).toEqual(new MazeWorld(map(), TEST_WAVES).stats());
  });
});
