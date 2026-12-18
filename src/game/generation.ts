import { MAP_CHECKPOINTS, MAP_RUINS, MAP_SIZE } from './config';
import { cellAt, neighbors } from './grid';
import type { GridSize, MazeMap, Point } from './grid';

export function generateMap(seed: string, size: GridSize = MAP_SIZE): MazeMap {
  const { width, height } = size;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 14 || height < 10) {
    throw new RangeError('A map needs at least 14 × 10 cells.');
  }

  const random = seededRandom(seed);
  const pick = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  const band = (length: number, fraction: number) => Math.round((length - 1) * fraction);
  const spawn = { x: 1, y: pick(band(height, 0.46), height - 3) };
  const exit = { x: width - 2, y: pick(band(height, 0.48), height - 3) };
  const { minCount, maxCount, minDistance } = MAP_CHECKPOINTS;
  const checkpointCount = pick(minCount, maxCount);
  const checkpoints: Point[] = [];
  let candidates: Point[] = [];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if ((x === spawn.x && y === spawn.y) || (x === exit.x && y === exit.y)) continue;
      candidates.push({ x, y });
    }
  }
  // The smallest grid starts with 94 candidates. Each pick removes at most 13
  // (distance < 3 using cardinal moves), so even the sixth pick has room.
  for (let i = 0; i < checkpointCount; i++) {
    const point = candidates[pick(0, candidates.length - 1)];
    checkpoints.push(point);
    candidates = candidates.filter(({ x, y }) => Math.abs(x - point.x) + Math.abs(y - point.y) >= minDistance);
  }
  const waypoints = [spawn, ...checkpoints, exit];

  const terrain = new Set<number>();
  for (let i = 0; i < Math.floor(width * height * MAP_RUINS.clustersPerCell); i++) {
    let cell = cellAt(size, pick(1, width - 2), pick(1, height - 2));
    const clusterSize = pick(MAP_RUINS.minClusterSize, MAP_RUINS.maxClusterSize);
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

  return {
    width,
    height,
    seed,
    terrain,
    spawn: cellAt(size, spawn.x, spawn.y),
    checkpoints: checkpoints.map(({ x, y }) => cellAt(size, x, y)),
    exit: cellAt(size, exit.x, exit.y),
  };
}

/** Seed shared by everyone playing on the same calendar day (local time), as DDMMYY. */
export function dailySeed(date: Date): string {
  return [date.getDate(), date.getMonth() + 1, date.getFullYear() % 100]
    .map((part) => String(part).padStart(2, '0'))
    .join('');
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
