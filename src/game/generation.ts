import { GENERATOR_VERSION, MAP_SIZE } from './config';
import { cellAt, neighbors } from './grid';
import type { GridSize, MazeMap, Point } from './grid';

export function generateMap(seed: string, size: GridSize = MAP_SIZE): MazeMap {
  const { width, height } = size;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 14 || height < 10) {
    throw new RangeError('A map needs at least 14 × 10 cells.');
  }

  const random = seededRandom(`${GENERATOR_VERSION}:${seed}`);
  const pick = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  const band = (length: number, fraction: number) => Math.round((length - 1) * fraction);
  const jitter = (value: number) => value + pick(-1, 1);
  const waypoints: readonly Point[] = [
    { x: 1, y: pick(band(height, 0.46), height - 3) },
    { x: jitter(band(width, 0.25)), y: jitter(band(height, 0.24)) },
    { x: jitter(band(width, 0.53)), y: jitter(band(height, 0.75)) },
    { x: jitter(band(width, 0.78)), y: jitter(band(height, 0.28)) },
    { x: width - 2, y: pick(band(height, 0.48), height - 3) },
  ];

  const terrain = new Set<number>();
  for (let i = 0; i < Math.floor(width * height * 0.052); i++) {
    let cell = cellAt(size, pick(1, width - 2), pick(1, height - 2));
    const clusterSize = pick(2, 6);
    for (let n = 0; n < clusterSize; n++) {
      terrain.add(cell);
      const adjacent = neighbors(size, cell);
      cell = adjacent[pick(0, adjacent.length - 1)];
    }
  }

  // Carve one witness route between each pair. These cells remain buildable.
  for (let i = 1; i < waypoints.length; i++) {
    let { x, y } = waypoints[i - 1];
    const goal = waypoints[i];
    while (x !== goal.x || y !== goal.y) {
      terrain.delete(cellAt(size, x, y));
      if (y === goal.y || (x !== goal.x && random() < 0.5)) x += Math.sign(goal.x - x);
      else y += Math.sign(goal.y - y);
    }
    terrain.delete(cellAt(size, x, y));
  }

  const [spawn, first, second, third, exit] = waypoints.map(({ x, y }) => cellAt(size, x, y));
  return {
    width,
    height,
    seed,
    version: GENERATOR_VERSION,
    terrain,
    spawn,
    checkpoints: [first, second, third],
    exit,
  };
}

function seededRandom(seed: string): () => number {
  let state = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    state = Math.imul(state ^ seed.charCodeAt(i), 0x01000193);
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
