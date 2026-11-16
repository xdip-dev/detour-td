import { itinerary, neighbors } from './grid';
import type { MazeMap } from './grid';

export interface Navigation {
  readonly fields: readonly Int32Array[];
  readonly routes: readonly (readonly number[])[];
  readonly distance: number;
}

export function buildNavigation(map: MazeMap, obstacles: ReadonlySet<number>): Navigation | undefined {
  const points = itinerary(map);
  const fields: Int32Array[] = [];
  const routes: number[][] = [];
  let distance = 0;

  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1];
    const goal = points[i];
    const field = reverseBfs(map, obstacles, goal);
    if (field[from] < 0) return undefined;

    const route = [from];
    let cell = from;
    while (cell !== goal) {
      cell = nextStep(map, field, cell)!; // A finite nonzero BFS distance has a predecessor.
      route.push(cell);
    }
    fields.push(field);
    routes.push(route);
    distance += field[from];
  }
  return { fields, routes, distance };
}

export function nextStep(map: MazeMap, field: Int32Array, cell: number): number | undefined {
  const distance = field[cell];
  if (distance <= 0) return undefined;
  return neighbors(map, cell).find((neighbor) => field[neighbor] === distance - 1);
}

function reverseBfs(map: MazeMap, obstacles: ReadonlySet<number>, target: number): Int32Array {
  const total = map.width * map.height;
  const field = new Int32Array(total).fill(-1);
  if (map.terrain.has(target) || obstacles.has(target)) return field;

  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  queue[tail++] = target;
  field[target] = 0;
  while (head < tail) {
    const cell = queue[head++];
    for (const adjacent of neighbors(map, cell)) {
      if (field[adjacent] !== -1 || map.terrain.has(adjacent) || obstacles.has(adjacent)) continue;
      field[adjacent] = field[cell] + 1;
      queue[tail++] = adjacent;
    }
  }

  return field;
}
