import { describe, expect, it } from 'vitest';
import { GENERATOR_VERSION, SIMULATION } from '../src/game/config';
import { generateMap } from '../src/game/generation';
import { cellAt, itinerary, neighbors } from '../src/game/grid';
import type { MazeMap } from '../src/game/grid';
import { buildNavigation } from '../src/game/navigation';
import { MazeWorld } from '../src/game/world';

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

describe('generation', () => {
  it('reproduces the same terrain and ordered waypoints for a seed and version', () => {
    const map = generateMap('LIME-018');
    expect(map.version).toBe(GENERATOR_VERSION);
    expect(generateMap('LIME-018')).toEqual(map);
    expect(generateMap('LIME-019').terrain).not.toEqual(map.terrain);
    expect(generateMap('δ ☀')).toEqual(generateMap('δ ☀'));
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
    world.dispatch({ type: 'send' });

    // The first monster has just passed both 3 and the exit on the way to 1.
    for (let i = 0; i < 11; i++) world.step();
    expect(world.enemyViews()[0]).toMatchObject({ id: 0, nextCheckpoint: 0 });
    expect(world.enemyViews()[0].x).toBeGreaterThan(2);
    expect(world.stats().segmentsReached).toEqual([0, 0, 0, 0]);

    // Once 1 and 2 are reached, passing the exit again still does not finish.
    for (let i = 0; i < 18; i++) world.step();
    expect(world.enemyViews()[0]).toMatchObject({ id: 0, nextCheckpoint: 2 });
    expect(world.enemyViews()[0].x).toBeLessThan(2);
    expect(world.stats().finished).toBe(0);

    toFinish(world);
    expect(world.stats().finished).toBe(SIMULATION.batchSize);
    expect(world.stats().segmentsReached).toEqual(Array(4).fill(SIMULATION.batchSize));
  });

  it('refuses to close the only valid path or build on a waypoint or natural rock', () => {
    const map = fixture('S.123E', '######');
    const world = new MazeWorld(map);
    expect(world.dispatch({ type: 'place', cell: map.checkpoints[0] })).toBe('waypoint');
    expect(world.dispatch({ type: 'place', cell: cellAt(map, 1, 1) })).toBe('terrain');
    expect(world.preview('place', 1)).toBe('route');
    expect(world.dispatch({ type: 'place', cell: 1 })).toBe('route');
    expect(world.obstacles.size).toBe(0);
    expect(world.navigation.distance).toBe(5);
    expect(world.revision).toBe(0);
  });

  it('finishes the committed step smoothly, then takes the new route', () => {
    const map = fixture('.......', 'S..123E', '.......');
    const world = new MazeWorld(map);
    const original = world.navigation.distance;
    world.dispatch({ type: 'send' });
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
    expect(world.stats().finished).toBe(SIMULATION.batchSize);
    expect(world.dispatch({ type: 'remove', cell: wall })).toBe('ok');
    expect(world.navigation.distance).toBe(original);
  });

  it('refuses to strand an active monster even if a new spawn still has a route', () => {
    const map = fixture('S.....123E', '.#####.###', '.......###');
    const world = new MazeWorld(map);
    world.dispatch({ type: 'send' });
    for (let i = 0; i < 10; i++) world.step();

    expect(world.dispatch({ type: 'place', cell: 1 })).toBe('ok');
    expect(buildNavigation(map, new Set([1, 5]))).toBeDefined();
    expect(world.dispatch({ type: 'place', cell: 5 })).toBe('stranded');
    expect([...world.obstacles]).toEqual([1]);
    toFinish(world);
    expect(world.stats().finished).toBe(SIMULATION.batchSize);
  });
});
