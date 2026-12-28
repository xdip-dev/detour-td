import { describe, expect, it } from 'vitest';
import { ECONOMY, LIMITS, SIMULATION, TOWER_REFUND, TOWERS, towerStats, upgradeCost, UPGRADES } from '../src/game/config';
import type { MazeMap } from '../src/game/grid';
import { MazeWorld } from '../src/game/world';
import { PLAIN } from './helpers';

// Three rows: the route runs along row 0, rows 1 and 2 are free to build on.
function map(length = 80): MazeMap {
  return { width: length, height: 3, seed: 'test', terrain: new Set([length * 3 - 1]),
    spawn: 0, checkpoints: [length - 3, length - 2, length - 1], exit: length * 2 - 1 };
}
type Internals = { gold: number; phase: string; tick: number; towers: Map<number, { readyAt: number }> };
function state(world: MazeWorld) { return world as unknown as Internals; }
function rich(world: MazeWorld) { state(world).gold = 10_000; return world; }

describe('selling', () => {
  it('refunds a tower from its base price, but none of its upgrades', () => {
    // Selling for more than the price would make gold out of nothing.
    expect(TOWER_REFUND).toBeLessThanOrEqual(ECONOMY.towerCost);
    expect(ECONOMY.wallRefund).toBeLessThanOrEqual(ECONOMY.wallCost);
    const world = rich(new MazeWorld(map()));
    const start = world.stats().gold;
    expect(world.dispatch({ type: 'place', cell: 160, tower: 'long' })).toBe('ok');
    expect(world.stats().gold).toBe(start - ECONOMY.towerCost);
    expect(world.dispatch({ type: 'upgrade', cell: 160, track: 'damage' })).toBe('ok');
    expect(world.dispatch({ type: 'remove', cell: 160 })).toBe('ok');
    expect(world.stats().gold).toBe(start - ECONOMY.towerCost - upgradeCost(0) + TOWER_REFUND);
  });
});

describe('structure limits', () => {
  it('caps walls and towers separately, and frees a slot when one is removed', () => {
    // Towers on row 1 and walls on row 2, on a map long enough for both limits.
    const length = 20 + Math.max(LIMITS.walls, LIMITS.towers);
    const world = rich(new MazeWorld(map(length)));
    const [firstTower, firstWall] = [length, 2 * length];
    const [nextTower, nextWall] = [firstTower + LIMITS.towers, firstWall + LIMITS.walls];
    for (let cell = firstWall; cell < nextWall; cell++) expect(world.dispatch({ type: 'place', cell })).toBe('ok');
    expect(world.preview('place', nextWall)).toBe('limit');
    expect(world.dispatch({ type: 'place', cell: nextWall })).toBe('limit');
    for (let cell = firstTower; cell < nextTower; cell++) expect(world.dispatch({ type: 'place', cell, tower: 'dual' })).toBe('ok');
    expect(world.dispatch({ type: 'place', cell: nextTower, tower: 'long' })).toBe('limit');
    expect(world.structureCounts).toEqual({ walls: LIMITS.walls, towers: LIMITS.towers });

    // Moving never counts against the limit.
    expect(world.dispatch({ type: 'move', from: firstWall, to: nextWall })).toBe('ok');
    expect(world.dispatch({ type: 'move', from: firstTower, to: nextTower })).toBe('ok');
    expect(world.structureCounts).toEqual({ walls: LIMITS.walls, towers: LIMITS.towers });

    expect(world.dispatch({ type: 'remove', cell: nextTower })).toBe('ok');
    expect(world.dispatch({ type: 'place', cell: nextTower, tower: 'long' })).toBe('ok');
    expect(world.dispatch({ type: 'remove', cell: nextWall })).toBe('ok');
    expect(world.dispatch({ type: 'place', cell: nextWall + 1 })).toBe('ok');
  });
});

describe('moving', () => {
  it('moves a tower for free, keeping its upgrades and cooldown', () => {
    const world = rich(new MazeWorld(map()));
    world.dispatch({ type: 'place', cell: 160, tower: 'long' });
    world.dispatch({ type: 'upgrade', cell: 160, track: 'speed' });
    state(world).towers.get(160)!.readyAt = 7;
    const gold = world.stats().gold;
    const revision = world.revision;
    expect(world.previewMove(160, 90)).toBe('ok');
    expect(world.dispatch({ type: 'move', from: 160, to: 90 })).toBe('ok');
    expect(world.stats().gold).toBe(gold);
    expect(world.revision).toBe(revision + 1);
    expect(world.structureAt(160)).toBeUndefined();
    expect(world.structureAt(90)).toMatchObject({ type: 'tower', kind: 'long', levels: { damage: 0, speed: 1 } });
    expect(state(world).towers.get(90)!.readyAt).toBe(7);
    expect(world.obstacles).toEqual(new Set([90]));
  });

  it('moves a wall and refuses illegal destinations', () => {
    const world = rich(new MazeWorld(map()));
    for (const cell of [85, 165, 100, 101]) expect(world.dispatch({ type: 'place', cell })).toBe('ok');
    expect(world.structureAt(100)).toEqual({ type: 'wall' });
    // Column 5 would be fully blocked once the wall is on row 0.
    expect(world.dispatch({ type: 'move', from: 100, to: 5 })).toBe('route');
    expect(world.dispatch({ type: 'move', from: 100, to: 101 })).toBe('occupied');
    expect(world.dispatch({ type: 'move', from: 100, to: 100 })).toBe('occupied');
    expect(world.dispatch({ type: 'move', from: 100, to: 0 })).toBe('waypoint');
    expect(world.dispatch({ type: 'move', from: 100, to: 239 })).toBe('terrain');
    expect(world.dispatch({ type: 'move', from: 102, to: 103 })).toBe('empty');
    expect(world.dispatch({ type: 'move', from: 100, to: 999 })).toBe('bounds');
    expect(world.obstacles).toEqual(new Set([85, 165, 100, 101]));
    // Freeing the wall's old cell is taken into account: it may move onto the route it was not blocking.
    expect(world.dispatch({ type: 'move', from: 165, to: 6 })).toBe('ok');
    expect(world.obstacles).toEqual(new Set([85, 6, 100, 101]));
  });

  it('is only allowed in preparation', () => {
    const world = rich(new MazeWorld(map()));
    expect(world.dispatch({ type: 'place', cell: 160, tower: 'long' })).toBe('ok');
    world.dispatch({ type: 'start-wave' });
    expect(world.previewMove(160, 161)).toBe('locked');
    expect(world.dispatch({ type: 'move', from: 160, to: 161 })).toBe('locked');
    expect(world.towerAt(160)).toBe('long');
  });
});

describe('upgrades', () => {
  it('grows the cost exponentially per track, with independent tracks and no cap', () => {
    const costs = [0, 1, 2, 3, 4].map(upgradeCost);
    costs.forEach((cost, level) => expect(cost).toBe(Math.ceil(UPGRADES.baseCost * UPGRADES.costGrowth ** level)));
    if (UPGRADES.costGrowth > 1) {
      // Rounded up, a price that grows slowly may hold for a level, but never drops.
      costs.slice(1).forEach((cost, k) => expect(cost).toBeGreaterThanOrEqual(costs[k]));
      expect(costs.at(-1)).toBeGreaterThan(costs[0]);
    }
    const levels = 12;
    const world = new MazeWorld(map());
    // Exactly enough for the tower, twelve damage levels and one speed level.
    state(world).gold = ECONOMY.towerCost + Array.from({ length: levels }, (_, level) => upgradeCost(level)).reduce((a, b) => a + b, 0) + upgradeCost(0);
    world.dispatch({ type: 'place', cell: 160, tower: 'dual' });
    let gold = world.stats().gold;
    for (let level = 0; level < levels; level++) {
      expect(world.dispatch({ type: 'upgrade', cell: 160, track: 'damage' })).toBe('ok');
      gold -= upgradeCost(level);
      expect(world.stats().gold).toBe(gold);
    }
    expect(world.dispatch({ type: 'upgrade', cell: 160, track: 'speed' })).toBe('ok');
    expect(world.stats().gold).toBe(gold - upgradeCost(0));
    expect(world.structureAt(160)).toMatchObject({ levels: { damage: levels, speed: 1 } });
  });

  it('applies to the effective stats used in combat', () => {
    // A tower that never reloads is a slip in the config, not a balance choice.
    for (const tower of Object.values(TOWERS)) expect(tower.shotsPerSecond).toBeGreaterThan(0);
    const levels = { damage: 2, speed: 3 };
    const stats = towerStats(TOWERS.dual, levels);
    expect(stats).toEqual({
      damage: Math.round(TOWERS.dual.damage * UPGRADES.damageGrowth ** 2),
      range: TOWERS.dual.range,
      targets: TOWERS.dual.targets,
      shotsPerSecond: TOWERS.dual.shotsPerSecond * UPGRADES.speedGrowth ** 3,
    });
    expect(towerStats(TOWERS.short, levels)).not.toHaveProperty('targets');
    for (let level = 0; level <= 8; level++) {
      expect(Number.isInteger(towerStats(TOWERS.freeze, { damage: level, speed: 0 }).damage)).toBe(true);
    }

    // One speed level shortens the reload of a real long tower to the upgraded rate, rounded up to whole ticks.
    const world = rich(new MazeWorld(map(), [{ groups: [{ species: PLAIN, count: 1, startTick: 0, intervalTicks: 0 }] }]));
    world.dispatch({ type: 'place', cell: 81, tower: 'long' });
    world.dispatch({ type: 'upgrade', cell: 81, track: 'speed' });
    world.dispatch({ type: 'start-wave' });
    let fired = 0;
    for (let i = 0; i < 400 && fired === 0; i++) fired = world.step().length;
    expect(fired).toBe(1);
    expect(state(world).towers.get(81)!.readyAt - state(world).tick).toBe(Math.ceil(SIMULATION.tickRate / towerStats(TOWERS.long, { damage: 0, speed: 1 }).shotsPerSecond));
  });

  it('is the only change allowed during a wave and leaves the maze untouched', () => {
    const world = rich(new MazeWorld(map()));
    world.dispatch({ type: 'place', cell: 160, tower: 'long' });
    world.dispatch({ type: 'place', cell: 161 });
    world.dispatch({ type: 'start-wave' });
    world.step();
    const nav = world.navigation;
    const obstacles = world.obstacles;
    const gold = world.stats().gold;
    expect(world.previewUpgrade(160, 'damage')).toBe('ok');
    expect(world.dispatch({ type: 'upgrade', cell: 160, track: 'damage' })).toBe('ok');
    expect(world.stats().gold).toBe(gold - upgradeCost(0));
    expect(world.navigation).toBe(nav);
    expect(world.obstacles).toBe(obstacles);
    expect(world.dispatch({ type: 'upgrade', cell: 161, track: 'damage' })).toBe('no-tower');
    expect(world.dispatch({ type: 'upgrade', cell: 162, track: 'speed' })).toBe('no-tower');
  });

  it('refuses without enough gold, and once the run is over', () => {
    const world = rich(new MazeWorld(map()));
    expect(world.dispatch({ type: 'place', cell: 160, tower: 'long' })).toBe('ok');
    state(world).gold = upgradeCost(0) - 1;
    expect(world.dispatch({ type: 'upgrade', cell: 160, track: 'speed' })).toBe('gold');
    expect(world.structureAt(160)).toMatchObject({ levels: { damage: 0, speed: 0 } });
    state(world).gold = upgradeCost(0);
    for (const phase of ['victory', 'defeat']) {
      state(world).phase = phase;
      expect(world.dispatch({ type: 'upgrade', cell: 160, track: 'speed' })).toBe('locked');
    }
  });

  it('is cleared with the towers on restart', () => {
    const world = rich(new MazeWorld(map()));
    expect(world.dispatch({ type: 'place', cell: 160, tower: 'long' })).toBe('ok');
    expect(world.dispatch({ type: 'upgrade', cell: 160, track: 'damage' })).toBe('ok');
    world.dispatch({ type: 'restart-waves' });
    expect(world.structureAt(160)).toBeUndefined();
    rich(world);
    expect(world.dispatch({ type: 'place', cell: 160, tower: 'long' })).toBe('ok');
    expect(world.structureAt(160)).toMatchObject({ levels: { damage: 0, speed: 0 } });
  });
});
