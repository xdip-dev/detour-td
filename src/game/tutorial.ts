import { TUTORIAL } from './config';
import { generateMap } from './generation';
import { cellAt, itinerary } from './grid';
import { buildNavigation } from './navigation';
import { MazeWorld } from './world';

/** The tutorial's level: its own map and wave, under the rules of any run. */
export function tutorialWorld(): MazeWorld {
  return new MazeWorld(generateMap(TUTORIAL.seed), [TUTORIAL.wave]);
}

export function tutorialTowerCell(world: MazeWorld): number {
  return cellAt(world.map, TUTORIAL.tower.x, TUTORIAL.tower.y);
}

export interface WallChoices {
  /** Cells of the route where a wall makes the longest detour. */
  readonly detour: readonly number[];
  /** Cells of the route where a wall would leave no way through: the game refuses it. */
  readonly blocked: readonly number[];
}

/** What one more wall would do on each cell of the current route, waypoints aside. */
export function wallChoices(world: MazeWorld): WallChoices {
  const waypoints = itinerary(world.map);
  const lengths = new Map([...new Set(world.navigation.routes.flat())]
    .filter(cell => !waypoints.includes(cell))
    .map(cell => [cell, buildNavigation(world.map, new Set([...world.obstacles, cell]))?.distance]));
  const longest = Math.max(...[...lengths.values()].map(length => length ?? 0));
  const cells = (length: number | undefined) => [...lengths.keys()].filter(cell => lengths.get(cell) === length);
  return { detour: cells(longest), blocked: cells(undefined) };
}
