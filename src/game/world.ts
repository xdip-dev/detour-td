import { SIMULATION } from './config';
import { cellPoint, itinerary } from './grid';
import type { MazeMap, Point } from './grid';
import { buildNavigation, nextStep } from './navigation';
import type { Navigation } from './navigation';

export type EditTool = 'place' | 'remove';
export type EditResult = 'ok' | 'bounds' | 'terrain' | 'waypoint' | 'occupied' | 'empty' | 'enemy' | 'route' | 'stranded';
export type MazeCommand = { type: EditTool; cell: number } | { type: 'send' };

interface Enemy {
  id: number;
  cell: number;
  nextCell?: number;
  progress: number;
  nextCheckpoint: number;
  previous: Point;
}

export interface EnemyView extends Point {
  id: number;
  nextCheckpoint: number;
}

export interface RunStats {
  readonly active: number;
  readonly waiting: number;
  readonly finished: number;
  readonly segmentsReached: readonly number[];
}

export class MazeWorld {
  readonly map: MazeMap;
  private readonly waypoints: readonly number[];
  private placed = new Set<number>();
  private nav: Navigation;
  private edits = 0;
  private enemies: Enemy[] = [];
  private pending = 0;
  private cooldown = 0;
  private nextId = 0;
  private finished = 0;
  private readonly reached: number[];

  constructor(map: MazeMap) {
    this.map = map;
    this.waypoints = itinerary(map);
    this.reached = this.waypoints.slice(1).map(() => 0);
    const nav = buildNavigation(map, this.placed);
    if (!nav) throw new Error('The map must have a complete route.');
    this.nav = nav;
  }

  get obstacles(): ReadonlySet<number> { return this.placed; }
  get navigation(): Navigation { return this.nav; }
  get revision(): number { return this.edits; }

  stats(): RunStats {
    return {
      active: this.enemies.length,
      waiting: this.pending,
      finished: this.finished,
      segmentsReached: [...this.reached],
    };
  }

  preview(tool: EditTool, cell: number): EditResult {
    return this.propose(tool, cell).result;
  }

  dispatch(command: { type: EditTool; cell: number }): EditResult;
  dispatch(command: { type: 'send' }): number;
  dispatch(command: MazeCommand): EditResult | number {
    if (command.type === 'send') {
      const queued = Math.min(SIMULATION.batchSize, SIMULATION.maxEnemies - this.pending - this.enemies.length);
      this.pending += queued;
      return queued;
    }

    const proposal = this.propose(command.type, command.cell);
    if (proposal.result === 'ok') {
      this.placed = proposal.obstacles;
      this.nav = proposal.nav;
      this.edits++;
    }
    return proposal.result;
  }

  step(): void {
    if (this.cooldown > 0) this.cooldown--;
    if (this.pending > 0 && this.cooldown === 0) {
      this.enemies.push({
        id: this.nextId++,
        cell: this.map.spawn,
        progress: 0,
        nextCheckpoint: 0,
        previous: cellPoint(this.map, this.map.spawn),
      });
      this.pending--;
      this.cooldown = SIMULATION.spawnIntervalTicks;
    }

    this.enemies = this.enemies.filter((enemy) => {
      enemy.previous = this.position(enemy);
      return this.advance(enemy);
    });
  }

  enemyViews(alpha = 1): EnemyView[] {
    return this.enemies.map((enemy) => {
      const current = this.position(enemy);
      return {
        id: enemy.id,
        x: enemy.previous.x + (current.x - enemy.previous.x) * alpha,
        y: enemy.previous.y + (current.y - enemy.previous.y) * alpha,
        nextCheckpoint: enemy.nextCheckpoint,
      };
    });
  }

  private propose(tool: EditTool, cell: number):
    | { result: 'ok'; obstacles: Set<number>; nav: Navigation }
    | { result: Exclude<EditResult, 'ok'> } {
    if (!Number.isInteger(cell) || cell < 0 || cell >= this.map.width * this.map.height) return { result: 'bounds' };
    if (this.map.terrain.has(cell)) return { result: 'terrain' };
    if (this.waypoints.includes(cell)) return { result: 'waypoint' };

    const obstacles = new Set(this.placed);
    if (tool === 'remove') {
      if (!obstacles.delete(cell)) return { result: 'empty' };
    } else {
      if (obstacles.has(cell)) return { result: 'occupied' };
      if (this.enemies.some((enemy) => enemy.cell === cell || enemy.nextCell === cell)) return { result: 'enemy' };
      obstacles.add(cell);
    }

    const nav = buildNavigation(this.map, obstacles);
    if (!nav) return { result: 'route' };

    // An enemy finishes its current step before following the replacement field.
    for (const enemy of this.enemies) {
      if (nav.fields[enemy.nextCheckpoint][enemy.nextCell ?? enemy.cell] < 0) {
        return { result: 'stranded' };
      }
    }
    return { result: 'ok', nav, obstacles };
  }

  private advance(enemy: Enemy): boolean {
    let travel: number = SIMULATION.cellsPerSecond / SIMULATION.tickRate;
    while (travel > 0) {
      const target = this.waypoints[enemy.nextCheckpoint + 1];
      if (enemy.nextCell === undefined) {
        if (enemy.cell === target) {
          this.reached[enemy.nextCheckpoint]++;
          enemy.nextCheckpoint++;
          if (enemy.cell === this.map.exit && enemy.nextCheckpoint === this.nav.fields.length) {
            this.finished++;
            return false;
          }
          continue;
        }
        enemy.nextCell = nextStep(this.map, this.nav.fields[enemy.nextCheckpoint], enemy.cell);
        if (enemy.nextCell === undefined) throw new Error('An enemy must be able to reach its next target.');
      }
      const remaining = 1 - enemy.progress;
      if (travel < remaining) {
        enemy.progress += travel;
        break;
      }
      travel -= remaining;
      enemy.cell = enemy.nextCell;
      enemy.nextCell = undefined;
      enemy.progress = 0;
    }
    return true;
  }

  private position(enemy: Enemy): Point {
    const from = cellPoint(this.map, enemy.cell);
    if (enemy.nextCell === undefined) return from;
    const to = cellPoint(this.map, enemy.nextCell);
    return {
      x: from.x + (to.x - from.x) * enemy.progress,
      y: from.y + (to.y - from.y) * enemy.progress,
    };
  }
}
