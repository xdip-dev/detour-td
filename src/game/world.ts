import { MONSTERS, SIMULATION, TOWERS, WAVES } from './config';
import type { MonsterKind, TowerKind } from './config';
import { cellPoint, itinerary } from './grid';
import type { MazeMap, Point } from './grid';
import { buildNavigation, nextStep } from './navigation';
import type { Navigation } from './navigation';

export type EditTool = 'place' | 'remove';
export type EditResult = 'ok' | 'bounds' | 'terrain' | 'waypoint' | 'occupied' | 'empty' | 'enemy' | 'route' | 'stranded';
type EditCommand = { type: 'place'; cell: number; tower?: TowerKind } | { type: 'remove'; cell: number };
type WaveCommand = { type: 'start-wave' } | { type: 'restart-waves' };
export type MazeCommand = EditCommand | WaveCommand;

interface Enemy {
  id: number;
  kind: MonsterKind;
  hp: number;
  cell: number;
  nextCell?: number;
  progress: number;
  nextCheckpoint: number;
  previous: Point;
}

export interface EnemyView extends Point {
  id: number;
  kind: MonsterKind;
  hp: number;
  nextCheckpoint: number;
}

interface Tower {
  readonly kind: TowerKind;
  readyAt: number;
}

export interface Shot {
  readonly cell: number;
  readonly kind: TowerKind;
  readonly target: Point;
}

export interface RunStats {
  readonly wave: number;
  readonly active: number;
  readonly waiting: number;
  readonly finished: number;
  readonly killed: number;
  readonly segmentsReached: readonly number[];
}

export class MazeWorld {
  readonly map: MazeMap;
  private readonly waypoints: readonly number[];
  private placed = new Set<number>();
  private readonly towers = new Map<number, Tower>();
  private nav: Navigation;
  private edits = 0;
  private restarts = 0;
  private enemies: Enemy[] = [];
  private tick = 0;
  private wave = 0;
  private pending = 0;
  private nextSpawnAt = 0;
  private nextId = 0;
  private finished = 0;
  private killed = 0;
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
  get runRevision(): number { return this.restarts; }

  towerAt(cell: number): TowerKind | undefined {
    return this.towers.get(cell)?.kind;
  }

  stats(): RunStats {
    return {
      wave: this.wave,
      active: this.enemies.length,
      waiting: this.pending,
      finished: this.finished,
      killed: this.killed,
      segmentsReached: [...this.reached],
    };
  }

  preview(tool: EditTool, cell: number): EditResult {
    return this.propose(tool, cell).result;
  }

  dispatch(command: EditCommand): EditResult;
  dispatch(command: WaveCommand): boolean;
  dispatch(command: MazeCommand): EditResult | boolean;
  dispatch(command: MazeCommand): EditResult | boolean {
    if (command.type === 'restart-waves') this.resetCombat();
    if (command.type === 'start-wave' || command.type === 'restart-waves') {
      const wave = WAVES[this.wave];
      if (!wave || this.pending > 0 || this.enemies.length > 0) return false;
      this.wave++;
      this.pending = wave.count;
      this.nextSpawnAt = this.tick + 1;
      return true;
    }

    const proposal = this.propose(command.type, command.cell);
    if (proposal.result === 'ok') {
      this.placed = proposal.obstacles;
      this.nav = proposal.nav;
      if (command.type === 'remove') this.towers.delete(command.cell);
      else if (command.tower) this.towers.set(command.cell, { kind: command.tower, readyAt: this.tick });
      this.edits++;
    }
    return proposal.result;
  }

  step(): Shot[] {
    this.tick++;
    if (this.pending > 0 && this.tick >= this.nextSpawnAt) this.spawnEnemy();
    this.enemies = this.enemies.filter((enemy) => {
      enemy.previous = this.position(enemy);
      return this.advance(enemy);
    });
    return this.attack();
  }

  enemyViews(alpha = 1): EnemyView[] {
    return this.enemies.map((enemy) => {
      const current = this.position(enemy);
      return {
        id: enemy.id,
        kind: enemy.kind,
        hp: enemy.hp,
        x: enemy.previous.x + (current.x - enemy.previous.x) * alpha,
        y: enemy.previous.y + (current.y - enemy.previous.y) * alpha,
        nextCheckpoint: enemy.nextCheckpoint,
      };
    });
  }

  private resetCombat(): void {
    this.restarts++;
    this.enemies = [];
    this.tick = 0;
    this.wave = 0;
    this.pending = 0;
    this.nextId = 0;
    this.finished = 0;
    this.killed = 0;
    this.reached.fill(0);
    for (const tower of this.towers.values()) tower.readyAt = 0;
  }

  private spawnEnemy(): void {
    const wave = WAVES[this.wave - 1];
    const monster = MONSTERS[wave.monster];
    this.enemies.push({
      id: this.nextId++,
      kind: wave.monster,
      hp: monster.hp,
      cell: this.map.spawn,
      progress: 0,
      nextCheckpoint: 0,
      previous: cellPoint(this.map, this.map.spawn),
    });
    this.pending--;
    this.nextSpawnAt = this.tick + Math.ceil(wave.spacing * SIMULATION.tickRate / monster.cellsPerSecond);
  }

  private attack(): Shot[] {
    const shots: Shot[] = [];
    if (this.towers.size === 0 || this.enemies.length === 0) return shots;

    const targets = this.enemies.map((enemy) => ({ enemy, position: this.position(enemy) }));
    const previousKills = this.killed;
    for (const [cell, tower] of this.towers) {
      if (this.tick < tower.readyAt) continue;
      const { damage, range, targets: limit, shotsPerSecond } = TOWERS[tower.kind];
      const { x, y } = cellPoint(this.map, cell);
      let hits = 0;
      // Enemies stay in spawn order. Later towers can only target survivors.
      for (const { enemy, position } of targets) {
        if (enemy.hp <= 0 || (position.x - x) ** 2 + (position.y - y) ** 2 > range ** 2) continue;
        enemy.hp -= damage;
        if (enemy.hp <= 0) this.killed++;
        shots.push({ cell, kind: tower.kind, target: position });
        if (++hits === limit) break;
      }
      if (hits > 0) tower.readyAt = this.tick + Math.ceil(SIMULATION.tickRate / shotsPerSecond);
    }
    if (this.killed !== previousKills) this.enemies = this.enemies.filter((enemy) => enemy.hp > 0);
    return shots;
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
    let travel = MONSTERS[enemy.kind].cellsPerSecond / SIMULATION.tickRate;
    while (travel > 0) {
      if (enemy.nextCell === undefined) {
        enemy.nextCell = nextStep(this.map, this.nav.fields[enemy.nextCheckpoint], enemy.cell);
        if (enemy.nextCell === undefined) throw new Error('An enemy must be able to reach its next target.');
      }
      const remaining = 1 - enemy.progress;
      if (travel + 1e-9 < remaining) {
        enemy.progress += travel;
        break;
      }
      travel -= remaining;
      enemy.cell = enemy.nextCell;
      enemy.nextCell = undefined;
      enemy.progress = 0;
      if (enemy.cell === this.waypoints[enemy.nextCheckpoint + 1]) {
        this.reached[enemy.nextCheckpoint]++;
        enemy.nextCheckpoint++;
        if (enemy.nextCheckpoint === this.nav.fields.length) {
          this.finished++;
          return false;
        }
      }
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
