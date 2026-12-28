import { describe, expect, it } from 'vitest';
import { MAP_CHECKPOINTS, MAP_RUINS, MAP_SIZE } from '../src/game/config';
import { dailySeed, generateMap } from '../src/game/generation';
import { cellPoint, itinerary, neighbors } from '../src/game/grid';
import { buildNavigation } from '../src/game/navigation';

const generationSampleCount = 2_000;
const generationSizes = [{ width: 14, height: 10 }, { width: 24, height: 18 }, { width: 32, height: 22 }];

describe('generation', () => {
  const { minCount, maxCount, minDistance } = MAP_CHECKPOINTS;

  it('reproduces the same terrain and ordered waypoints for a seed', () => {
    const [size] = generationSizes;
    const map = generateMap('LIME-018', size);
    expect(generateMap('LIME-018')).toMatchObject(MAP_SIZE);
    expect(generateMap('LIME-018', size)).toEqual(map);
    const otherMaps = ['LIME-019', 'δ ☀'].map(seed => generateMap(seed, size));
    expect(otherMaps.some(other =>
      itinerary(other).some((cell, index) => cell !== itinerary(map)[index]) ||
      other.terrain.size !== map.terrain.size ||
      [...other.terrain].some(cell => !map.terrain.has(cell)),
    )).toBe(true);
    expect(generateMap('δ ☀', size)).toEqual(generateMap('δ ☀', size));
  });

  it('generates legal ordered routes across 2,000 seeds and three map sizes', () => {
    const countsBySize = generationSizes.map(() => new Set<number>());
    let ruins = 0;
    let clusters = 0;
    for (let i = 0; i < generationSampleCount; i++) {
      const sizeIndex = i % generationSizes.length;
      const map = generateMap(`seed-${i}`, generationSizes[sizeIndex]);
      const points = itinerary(map);
      const navigation = buildNavigation(map, new Set());
      if (new Set(points).size !== points.length || navigation?.routes.length !== points.length - 1) {
        throw new Error(`Invalid waypoints: ${map.seed}`);
      }
      countsBySize[sizeIndex].add(map.checkpoints.length);
      ruins += map.terrain.size;
      clusters += Math.floor(map.width * map.height * MAP_RUINS.clustersPerCell);
      const checkpoints = map.checkpoints.map(cell => cellPoint(map, cell));
      checkpoints.forEach(({ x, y }, index) => {
        for (const other of checkpoints.slice(0, index)) {
          if (Math.abs(x - other.x) + Math.abs(y - other.y) < minDistance) {
            throw new Error(`Checkpoints too close: ${map.seed}`);
          }
        }
      });
      navigation.routes.forEach((route, segment) => {
        if (route[0] !== points[segment] || route.at(-1) !== points[segment + 1] ||
          route.some((cell, j) => map.terrain.has(cell) || (j > 0 && !neighbors(map, route[j - 1]).includes(cell)))) {
          throw new Error(`Invalid segment ${segment + 1}: ${map.seed}`);
        }
      });
    }
    const everyCount = Array.from({ length: maxCount - minCount + 1 }, (_, i) => minCount + i);
    countsBySize.forEach(counts => expect(counts).toEqual(new Set(everyCount)));
    // Clusters overlap and routes are carved through them: both only ever leave fewer ruins.
    expect(ruins).toBeLessThanOrEqual(clusters * MAP_RUINS.maxClusterSize);
    expect(ruins > 0).toBe(clusters > 0);
  });

  it('allows the checkpoints every map has to appear in any quadrant', () => {
    const quadrantsByIndex = Array.from({ length: minCount }, () => new Set<number>());
    for (let i = 0; i < 64; i++) {
      const map = generateMap(`quadrants-${i}`);
      map.checkpoints.slice(0, minCount).forEach((cell, index) => {
        const { x, y } = cellPoint(map, cell);
        quadrantsByIndex[index].add(Number(x >= map.width / 2) + 2 * Number(y >= map.height / 2));
      });
    }
    quadrantsByIndex.forEach(quadrants => expect(quadrants.size).toBe(4));
  });

  it('derives the daily seed from the calendar date as DDMMYY', () => {
    expect(dailySeed(new Date(2026, 0, 5))).toBe('050126');
    expect(dailySeed(new Date(2026, 11, 18, 0, 0))).toBe('181226');
    expect(dailySeed(new Date(2026, 11, 18, 23, 59))).toBe('181226');
  });
});
