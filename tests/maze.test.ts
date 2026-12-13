import { describe, expect, it, vi } from 'vitest';
import { ECONOMY, GENERATOR_VERSION, TOWER_REFUND, WAVES } from '../src/game/config';
import { cellAt } from '../src/game/grid';
import type { MazeMap } from '../src/game/grid';
import { MazeWorld } from '../src/game/world';

// These scenarios depend on specific prices, movement and firing timings.
vi.mock('../src/game/config', async (importOriginal) => {
  const config = await importOriginal<typeof import('../src/game/config')>();
  const economy = {
    startingGold: 20,
    waveReward: 10,
    towerCost: 10,
    towerRefundRate: 0.75,
    wallCost: 1,
    wallRefund: 1,
    rockRemovalCost: 20,
  };
  return {
    ...config,
    // Enough lives for every scenario to run its waves without ending in defeat.
    GAME: { ...config.GAME, startingLives: 100 },
    SIMULATION: { tickRate: 30 },
    ECONOMY: economy,
    TOWER_REFUND: config.calculateTowerRefund(economy.towerCost, economy.towerRefundRate),
    TOWERS: {
      ...config.TOWERS,
      short: { ...config.TOWERS.short, damage: 5 },
      dual: { damage: 3, range: 4, targets: 2, shotsPerSecond: 1 },
      long: { damage: 1, range: 8, targets: 1, shotsPerSecond: 3 },
    },
    SPECIES: {
      heavy: { archetype: 'walker', hp: 20, cellsPerSecond: 3 },
      standard: { archetype: 'walker', hp: 10, cellsPerSecond: 6 },
      fast: { archetype: 'walker', hp: 5, cellsPerSecond: 12 },
    },
    WAVES: [
      { groups: [{ species: 'heavy', count: 6, startTick: 0, intervalTicks: 20 }] },
      { groups: [{ species: 'standard', count: 10, startTick: 0, intervalTicks: 5 }] },
      { groups: [{ species: 'fast', count: 8, startTick: 0, intervalTicks: 25 }] },
    ],
  };
});

function fixture(...rows: string[]): MazeMap {
  const cells = rows.join('');
  return {
    width: rows[0].length,
    height: rows.length,
    seed: 'fixture',
    version: GENERATOR_VERSION,
    terrain: new Set(Array.from(cells.matchAll(/#/g), (match) => match.index)),
    spawn: cells.indexOf('S'),
    checkpoints: ['1', '2', '3'].map((character) => cells.indexOf(character)),
    exit: cells.indexOf('E'),
  };
}

function toFinish(world: MazeWorld): void {
  for (let i = 0; i < 2000; i++) {
    const { active, waiting } = world.stats();
    if (active === 0 && waiting === 0) return;
    world.step();
  }
  throw new Error('The monsters did not finish.');
}

function step(world: MazeWorld, ticks: number): void {
  for (let i = 0; i < ticks; i++) world.step();
}

describe('ordered checkpoint simulation', () => {
  it('ignores checkpoint 3 and the exit encountered before the first checkpoint', () => {
    const world = new MazeWorld(fixture('S3E12'));
    world.dispatch({ type: 'start-wave' });

    // The first monster has just passed both 3 and the exit on the way to 1.
    step(world, 22);
    expect(world.enemyViews()[0]).toMatchObject({ id: 0, nextCheckpoint: 0 });
    expect(world.enemyViews()[0].x).toBeGreaterThan(2);

    // Once 1 and 2 are reached, passing the exit again still does not finish.
    step(world, 39);
    expect(world.enemyViews()[0]).toMatchObject({ id: 0, nextCheckpoint: 2 });
    expect(world.enemyViews()[0].x).toBeLessThan(2);
    expect(world.stats().finished).toBe(0);

    toFinish(world);
    expect(world.stats().finished).toBe(WAVES[0].groups[0].count);
  });

  it('refuses to close the only valid path or build on a waypoint or natural rock', () => {
    const map = fixture('S.123E', '######');
    const world = new MazeWorld(map);
    expect(world.dispatch({ type: 'place', cell: map.checkpoints[0] })).toBe('waypoint');
    expect(world.dispatch({ type: 'place', cell: cellAt(map, 1, 1) })).toBe('terrain');
    expect(world.preview('place', 1)).toBe('route');
    expect(world.dispatch({ type: 'place', cell: 1, tower: 'short' })).toBe('route');
    expect(world.obstacles.size).toBe(0);
    expect(world.towerAt(1)).toBeUndefined();
    expect(world.navigation.distance).toBe(5);
    expect(world.revision).toBe(0);
    expect(world.stats().gold).toBe(ECONOMY.startingGold);
  });


});

const straightRoute = `S${'.'.repeat(30)}123E`;
const combatMap = fixture(straightRoute, '.'.repeat(straightRoute.length));

describe('construction economy', () => {
  it('charges for towers only when built and rounds up their 75 percent refund', () => {
    const world = new MazeWorld(combatMap);
    const first = cellAt(combatMap, 1, 1);
    const second = cellAt(combatMap, 2, 1);
    const third = cellAt(combatMap, 3, 1);
    const start = ECONOMY.startingGold;
    // Scenario set by the mocked config: the purse buys exactly two towers and nothing else.
    expect(start).toBe(2 * ECONOMY.towerCost);
    expect(world.stats().gold).toBe(start);
    expect(world.preview('place', first, 'short')).toBe('ok');
    expect(world.stats().gold).toBe(start);
    expect(world.dispatch({ type: 'place', cell: first, tower: 'short' })).toBe('ok');
    expect(world.stats().gold).toBe(start - ECONOMY.towerCost);
    expect(world.dispatch({ type: 'place', cell: first, tower: 'dual' })).toBe('occupied');
    expect(world.dispatch({ type: 'place', cell: second, tower: 'dual' })).toBe('ok');
    expect(world.stats().gold).toBe(0);
    expect(world.preview('place', third, 'long')).toBe('gold');
    expect(world.dispatch({ type: 'place', cell: third, tower: 'long' })).toBe('gold');
    expect(world.dispatch({ type: 'place', cell: third })).toBe('gold');
    expect(world.obstacles).toEqual(new Set([first, second]));
    expect(world.dispatch({ type: 'remove', cell: first })).toBe('ok');
    expect(world.dispatch({ type: 'remove', cell: first })).toBe('empty');
    expect(TOWER_REFUND).toBe(Math.ceil(ECONOMY.towerCost * ECONOMY.towerRefundRate));
    expect(world.stats().gold).toBe(TOWER_REFUND);
  });

  it('refunds walls and charges the dedicated skill to break rocks', () => {
    const map = fixture('S.#123E', '....#..');
    const world = new MazeWorld(map);
    const wall = cellAt(map, 0, 1);
    const rock = cellAt(map, 2, 0);
    const original = world.navigation;
    expect(world.preview('remove', rock)).toBe('terrain');
    expect(world.dispatch({ type: 'remove', cell: rock })).toBe('terrain');
    expect(world.map.terrain.has(rock)).toBe(true);
    const start = ECONOMY.startingGold;
    // Scenario set by the mocked config: the rock costs the whole purse, so one wall makes it unaffordable.
    expect(start - ECONOMY.wallCost).toBeLessThan(ECONOMY.rockRemovalCost);
    expect(start).toBeGreaterThanOrEqual(ECONOMY.rockRemovalCost);
    expect(world.stats().gold).toBe(start);

    expect(world.dispatch({ type: 'place', cell: wall })).toBe('ok');
    expect(world.stats().gold).toBe(start - ECONOMY.wallCost);
    expect(world.dispatch({ type: 'break-rock', cell: wall })).toBe('no-rock');
    expect(world.preview('break-rock', rock)).toBe('gold');
    expect(world.dispatch({ type: 'break-rock', cell: rock })).toBe('gold');
    expect(world.map.terrain.has(rock)).toBe(true);
    expect(world.navigation.distance).toBe(original.distance);
    expect(world.stats().gold).toBe(start - ECONOMY.wallCost);

    expect(world.dispatch({ type: 'remove', cell: wall })).toBe('ok');
    expect(world.obstacles.has(wall)).toBe(false);
    expect(world.dispatch({ type: 'remove', cell: wall })).toBe('empty');
    expect(world.stats().gold).toBe(start - ECONOMY.wallCost + ECONOMY.wallRefund);

    expect(world.preview('break-rock', rock)).toBe('ok');
    expect(world.map.terrain.has(rock)).toBe(true);
    expect(world.stats().gold).toBe(start - ECONOMY.wallCost + ECONOMY.wallRefund);
    expect(world.dispatch({ type: 'break-rock', cell: rock })).toBe('ok');
    expect(world.map.terrain.has(rock)).toBe(false);
    expect(world.navigation.distance).toBe(original.distance - 2);
    expect(world.navigation.routes[0]).toContain(rock);
    expect(world.dispatch({ type: 'break-rock', cell: rock })).toBe('no-rock');
    expect(world.stats().gold).toBe(start - ECONOMY.wallCost + ECONOMY.wallRefund - ECONOMY.rockRemovalCost);
    expect(new MazeWorld(map).map.terrain.has(rock)).toBe(true);
  });
});
