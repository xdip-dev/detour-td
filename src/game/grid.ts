export interface GridSize {
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface MazeMap extends GridSize {
  readonly seed: string;
  readonly version: number;
  readonly terrain: ReadonlySet<number>;
  readonly spawn: number;
  readonly checkpoints: readonly number[];
  readonly exit: number;
}

export function cellAt(grid: GridSize, x: number, y: number): number {
  return y * grid.width + x;
}

export function cellPoint(grid: GridSize, cell: number): Point {
  return { x: cell % grid.width, y: Math.floor(cell / grid.width) };
}

// This order also breaks ties between equally short paths.
export function neighbors(grid: GridSize, cell: number): number[] {
  const { x, y } = cellPoint(grid, cell);
  const result: number[] = [];
  if (x + 1 < grid.width) result.push(cell + 1);
  if (y + 1 < grid.height) result.push(cell + grid.width);
  if (x > 0) result.push(cell - 1);
  if (y > 0) result.push(cell - grid.width);
  return result;
}

export function itinerary(map: MazeMap): readonly number[] {
  return [map.spawn, ...map.checkpoints, map.exit];
}
