import { describe, expect, it, vi } from 'vitest';
import { ECONOMY, GENERATOR_VERSION, MONSTERS, SIMULATION, TOWERS, WAVES } from '../src/game/config';
import { generateMap } from '../src/game/generation';
import { cellAt, itinerary, neighbors } from '../src/game/grid';
import type { MazeMap } from '../src/game/grid';
import { buildNavigation } from '../src/game/navigation';
import { MazeWorld } from '../src/game/world';

// These scenarios depend on specific prices, movement and firing timings.
vi.mock('../src/game/config', async (importOriginal) => {
  const config = await importOriginal<typeof import('../src/game/config')>();
  const economy = {
    startingGold: 20,
    waveReward: 10,
    killReward: 1,
    towerCost: 10,
    towerRefundRate: 0.75,
    wallCost: 1,
    wallRefund: 1,
    rockRemovalCost: 20,
  };
  return {
    ...config,
    SIMULATION: { tickRate: 30 },
    ECONOMY: economy,
    TOWER_REFUND: config.calculateTowerRefund(economy.towerCost, economy.towerRefundRate),
    TOWERS: {
      short: { damage: 5, range: 2, targets: 1, shotsPerSecond: 1.5 },
      dual: { damage: 3, range: 4, targets: 2, shotsPerSecond: 1 },
      long: { damage: 1, range: 8, targets: 1, shotsPerSecond: 3 },
    },
    MONSTERS: {
      heavy: { hp: 20, cellsPerSecond: 3 },
      standard: { hp: 10, cellsPerSecond: 6 },
      fast: { hp: 5, cellsPerSecond: 12 },
    },
    WAVES: [
      { monster: 'heavy', count: 6, spacing: 2 },
      { monster: 'standard', count: 10, spacing: 1 },
      { monster: 'fast', count: 8, spacing: 10 },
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

describe('generation', () => {
  it('reproduces the same terrain and ordered waypoints for a seed and version', () => {
    const size = { width: 24, height: 18 };
    const map = generateMap('LIME-018', size);
    expect(map.version).toBe(GENERATOR_VERSION);
    expect(generateMap('LIME-018', size)).toEqual(map);
    expect(generateMap('LIME-019', size).terrain).not.toEqual(map.terrain);
    expect(generateMap('δ ☀', size)).toEqual(generateMap('δ ☀', size));
  });

  it('generates legal ordered routes across 2,000 seeds and three map sizes', () => {
    const sizes = [{ width: 14, height: 10 }, { width: 24, height: 18 }, { width: 32, height: 22 }];
    for (let i = 0; i < 2_000; i++) {
      const map = generateMap(`seed-${i}`, sizes[i % sizes.length]);
      const points = itinerary(map);
      const navigation = buildNavigation(map, new Set());
      if (new Set(points).size !== 5 || !navigation) throw new Error(`Unreachable waypoints: ${map.seed}`);
      navigation.routes.forEach((route, segment) => {
        if (route[0] !== points[segment] || route.at(-1) !== points[segment + 1] ||
          route.some((cell, j) => map.terrain.has(cell) || (j > 0 && !neighbors(map, route[j - 1]).includes(cell)))) {
          throw new Error(`Invalid segment ${segment + 1}: ${map.seed}`);
        }
      });
    }
  });
});

describe('ordered checkpoint simulation', () => {
  it('ignores checkpoint 3 and the exit encountered before the first checkpoint', () => {
    const world = new MazeWorld(fixture('S3E12'));
    world.dispatch({ type: 'start-wave' });

    // The first monster has just passed both 3 and the exit on the way to 1.
    step(world, 22);
    expect(world.enemyViews()[0]).toMatchObject({ id: 0, nextCheckpoint: 0 });
    expect(world.enemyViews()[0].x).toBeGreaterThan(2);
    expect(world.stats().segmentsReached).toEqual([0, 0, 0, 0]);

    // Once 1 and 2 are reached, passing the exit again still does not finish.
    step(world, 39);
    expect(world.enemyViews()[0]).toMatchObject({ id: 0, nextCheckpoint: 2 });
    expect(world.enemyViews()[0].x).toBeLessThan(2);
    expect(world.stats().finished).toBe(0);

    toFinish(world);
    expect(world.stats().finished).toBe(WAVES[0].count);
    expect(world.stats().segmentsReached).toEqual(Array(4).fill(WAVES[0].count));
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

  it('finishes the committed step smoothly, then takes the new route', () => {
    const map = fixture('.......', 'S..123E', '.......');
    const world = new MazeWorld(map);
    const original = world.navigation.distance;
    world.dispatch({ type: 'start-wave' });
    world.step();

    const position = world.enemyViews()[0];
    expect(position.x).toBeGreaterThan(0);
    expect(position.x).toBeLessThan(1);
    expect(world.dispatch({ type: 'place', cell: cellAt(map, 1, 1) })).toBe('enemy');

    const wall = cellAt(map, 2, 1);
    expect(world.dispatch({ type: 'place', cell: wall })).toBe('ok');
    expect(world.enemyViews()[0]).toEqual(position);
    expect(world.navigation.distance).toBe(original + 2);
    expect(world.dispatch({ type: 'place', cell: wall })).toBe('occupied');

    for (let i = 0; i < 12; i++) {
      world.step();
      const first = world.enemyViews().find(({ id }) => id === 0)!;
      expect(first.x === 2 && first.y === 1).toBe(false);
    }
    expect(world.enemyViews()[0].y).not.toBe(1);

    toFinish(world);
    expect(world.stats().finished).toBe(WAVES[0].count);
    expect(world.dispatch({ type: 'remove', cell: wall })).toBe('ok');
    expect(world.navigation.distance).toBe(original);
  });

  it('refuses to strand an active monster even if a new spawn still has a route', () => {
    const map = fixture('S.....123E', '.#####.###', '.......###');
    const world = new MazeWorld(map);
    world.dispatch({ type: 'start-wave' });
    step(world, 20);

    expect(world.dispatch({ type: 'place', cell: 1 })).toBe('ok');
    expect(buildNavigation(map, new Set([1, 5]))).toBeDefined();
    expect(world.dispatch({ type: 'place', cell: 5, tower: 'long' })).toBe('stranded');
    expect([...world.obstacles]).toEqual([1]);
    toFinish(world);
    expect(world.stats().finished).toBe(WAVES[0].count);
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
    expect(world.stats().gold).toBe(20);
    expect(world.preview('place', first, 'short')).toBe('ok');
    expect(world.stats().gold).toBe(20);
    expect(world.dispatch({ type: 'place', cell: first, tower: 'short' })).toBe('ok');
    expect(world.stats().gold).toBe(10);
    expect(world.dispatch({ type: 'place', cell: first, tower: 'dual' })).toBe('occupied');
    expect(world.dispatch({ type: 'place', cell: second, tower: 'dual' })).toBe('ok');
    expect(world.stats().gold).toBe(0);
    expect(world.preview('place', third, 'long')).toBe('gold');
    expect(world.dispatch({ type: 'place', cell: third, tower: 'long' })).toBe('gold');
    expect(world.dispatch({ type: 'place', cell: third })).toBe('gold');
    expect(world.obstacles).toEqual(new Set([first, second]));
    expect(world.dispatch({ type: 'remove', cell: first })).toBe('ok');
    expect(world.dispatch({ type: 'remove', cell: first })).toBe('empty');
    expect(world.stats().gold).toBe(8);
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
    expect(world.stats().gold).toBe(20);

    expect(world.dispatch({ type: 'place', cell: wall })).toBe('ok');
    expect(world.stats().gold).toBe(19);
    expect(world.dispatch({ type: 'break-rock', cell: wall })).toBe('no-rock');
    expect(world.preview('break-rock', rock)).toBe('gold');
    expect(world.dispatch({ type: 'break-rock', cell: rock })).toBe('gold');
    expect(world.map.terrain.has(rock)).toBe(true);
    expect(world.navigation.distance).toBe(original.distance);
    expect(world.stats().gold).toBe(19);

    expect(world.dispatch({ type: 'remove', cell: wall })).toBe('ok');
    expect(world.obstacles.has(wall)).toBe(false);
    expect(world.dispatch({ type: 'remove', cell: wall })).toBe('empty');
    expect(world.stats().gold).toBe(20);

    expect(world.preview('break-rock', rock)).toBe('ok');
    expect(world.map.terrain.has(rock)).toBe(true);
    expect(world.stats().gold).toBe(20);
    expect(world.dispatch({ type: 'break-rock', cell: rock })).toBe('ok');
    expect(world.map.terrain.has(rock)).toBe(false);
    expect(world.navigation.distance).toBe(original.distance - 2);
    expect(world.navigation.routes[0]).toContain(rock);
    expect(world.dispatch({ type: 'break-rock', cell: rock })).toBe('no-rock');
    expect(world.stats().gold).toBe(0);
    expect(new MazeWorld(map).map.terrain.has(rock)).toBe(true);
  });
});

describe('waves', () => {
  it('spawns each configured group in order with the specified spacing and speed', () => {
    const world = new MazeWorld(combatMap);
    const start = () => world.dispatch({ type: 'start-wave' });
    let total = 0;
    for (const [index, wave] of WAVES.entries()) {
      const monster = MONSTERS[wave.monster];
      const interval = Math.ceil(wave.spacing * SIMULATION.tickRate / monster.cellsPerSecond);
      expect(start()).toBe(true);
      expect(world.stats()).toMatchObject({
        wave: index + 1, waiting: wave.count, active: 0, gold: ECONOMY.startingGold + index * ECONOMY.waveReward,
      });
      expect(start()).toBe(false);
      world.step();
      const first = world.enemyViews()[0];
      expect(first).toMatchObject({ kind: wave.monster, hp: monster.hp });
      expect(first.x).toBeCloseTo(monster.cellsPerSecond / SIMULATION.tickRate);
      step(world, interval - 1);
      expect(world.stats().active).toBe(1);
      world.step();
      const [leading, following] = world.enemyViews();
      expect(leading.x - following.x).toBeCloseTo(wave.spacing);
      toFinish(world);
      total += wave.count;
      expect(world.stats()).toMatchObject({
        finished: total, killed: 0, active: 0, waiting: 0, gold: ECONOMY.startingGold + (index + 1) * ECONOMY.waveReward,
      });
    }
    expect(start()).toBe(false);
  });

  it.each(['during', 'after'] as const)('restarts %s the sequence with the same layout and fresh combat', (when) => {
    const world = new MazeWorld(combatMap);
    const tower = cellAt(combatMap, 0, 1);
    const wall = cellAt(combatMap, 12, 0);
    expect(world.dispatch({ type: 'place', cell: tower, tower: 'short' })).toBe('ok');
    expect(world.dispatch({ type: 'place', cell: wall })).toBe('ok');
    const navigation = world.navigation;

    for (let i = 0; i < WAVES.length; i++) {
      expect(world.dispatch({ type: 'start-wave' })).toBe(true);
      if (when === 'during' && i === 1) {
        world.step();
        expect(world.stats()).toMatchObject({ active: 1, waiting: WAVES[i].count - 1 });
        break;
      }
      toFinish(world);
    }
    expect(world.stats().finished).toBeGreaterThan(0);
    if (when === 'after') expect(world.stats().killed).toBeGreaterThan(0);
    const { gold } = world.stats();

    expect(world.dispatch({ type: 'restart-waves' })).toBe(true);
    expect(world.stats()).toEqual({
      wave: 1, active: 0, waiting: WAVES[0].count, finished: 0, killed: 0, gold,
      segmentsReached: [0, 0, 0, 0],
    });
    expect(world.obstacles).toEqual(new Set([tower, wall]));
    expect(world.towerAt(tower)).toBe('short');
    expect(world.navigation).toBe(navigation);
    expect(world.step()).toHaveLength(1);
    expect(world.enemyViews()).toMatchObject([{ id: 0, kind: 'heavy', hp: MONSTERS.heavy.hp - TOWERS.short.damage }]);
    toFinish(world);
    expect(world.stats().gold).toBe(gold + ECONOMY.waveReward);
    expect(world.dispatch({ type: 'start-wave' })).toBe(true);
    expect(world.stats().wave).toBe(2);
  });
});

describe('tower combat', () => {
  it.each([
    { kind: 'short', x: 2, firstShot: 3 },
    { kind: 'long', x: 9, firstShot: 11 },
  ] as const)('uses the circular range and damage of a $kind tower', ({ kind, x, firstShot }) => {
    const world = new MazeWorld(combatMap);
    const tower = TOWERS[kind];
    const cell = cellAt(combatMap, x, 1);
    expect(world.dispatch({ type: 'place', cell, tower: kind })).toBe('ok');
    expect(world.towerAt(cell)).toBe(kind);
    expect(world.obstacles.has(cell)).toBe(true);
    world.dispatch({ type: 'start-wave' });
    for (let i = 1; i < firstShot; i++) expect(world.step()).toEqual([]);
    expect(world.step()).toHaveLength(1);
    expect(world.enemyViews()[0].hp).toBe(MONSTERS.heavy.hp - tower.damage);
    expect(world.dispatch({ type: 'remove', cell })).toBe('ok');
    expect(world.towerAt(cell)).toBeUndefined();
    expect(world.obstacles.has(cell)).toBe(false);
    step(world, SIMULATION.tickRate);
    expect(world.enemyViews()[0].hp).toBe(MONSTERS.heavy.hp - tower.damage);
  });

  it('hits two distinct targets per volley and waits for its firing cooldown', () => {
    const world = new MazeWorld(combatMap);
    const cell = cellAt(combatMap, 2, 1);
    expect(world.dispatch({ type: 'place', cell, tower: 'dual' })).toBe('ok');
    world.dispatch({ type: 'start-wave' });
    expect(world.step()).toHaveLength(1);
    for (let i = 0; i < SIMULATION.tickRate - 1; i++) expect(world.step()).toEqual([]);
    expect(world.enemyViews().map(({ hp }) => hp)).toEqual([17, 20]);
    const shots = world.step();
    expect(shots).toHaveLength(2);
    expect(shots[0].target).not.toEqual(shots[1].target);
    expect(world.enemyViews().map(({ hp }) => hp)).toEqual([14, 17]);
  });

  it('counts a killed monster once and frees the wave when the last one is killed', () => {
    const world = new MazeWorld(combatMap);
    const cells = [cellAt(combatMap, 0, 1), cellAt(combatMap, 1, 1)];
    for (const cell of cells) expect(world.dispatch({ type: 'place', cell, tower: 'short' })).toBe('ok');
    let total = 0;
    for (const wave of WAVES.slice(0, 2)) {
      expect(world.dispatch({ type: 'start-wave' })).toBe(true);
      toFinish(world);
      total += wave.count;
      expect(world.stats().finished + world.stats().killed).toBe(total);
    }
    const before = world.stats();
    world.dispatch({ type: 'start-wave' });
    expect(world.step()).toHaveLength(1);
    expect(world.stats()).toMatchObject({
      active: 0, waiting: WAVES[2].count - 1, killed: before.killed + 1, finished: before.finished, gold: before.gold + 1,
    });
    toFinish(world);
    step(world, SIMULATION.tickRate);
    expect(world.stats()).toMatchObject({
      active: 0, waiting: 0, killed: before.killed + WAVES[2].count, finished: before.finished,
      gold: before.gold + WAVES[2].count + ECONOMY.waveReward,
    });
  });
});
