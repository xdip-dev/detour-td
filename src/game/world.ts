import { ECONOMY, GAME, LIMITS, routeWearShare, SHOP, SHOP_ITEMS, waveReward, waveSchedule, SIMULATION, TOWERS, TOWER_REFUND, towerStats, upgradeCost, WAVES } from './config';
import type { ModifierId, ShopItem, Spawn, SpeciesId, TowerKind, TowerLevels, UpgradeTrack, Wave } from './config';
import { cellPoint, itinerary } from './grid';
import type { MazeMap, Point } from './grid';
import { createMonster } from './monster';
import type { AbilityView, Hit, Monster } from './monster';
import { buildNavigation, nextStep } from './navigation';
import type { Navigation } from './navigation';

export type EditTool = 'place' | 'remove' | 'break-rock';
/** `victory` means every wave of the current palier is cleared; the run may go on to the next one. */
export type Phase = 'preparation' | 'wave' | 'victory' | 'defeat';
export type EditResult = 'locked' | 'ok' | 'bounds' | 'terrain' | 'no-rock' | 'waypoint' | 'occupied' | 'empty' | 'enemy' | 'route' | 'stranded' | 'gold' | 'limit' | 'no-tower' | 'sold-out';
type EditCommand =
  | { type: 'place'; cell: number; tower?: TowerKind }
  | { type: 'remove' | 'break-rock'; cell: number }
  // Free; the tower keeps its upgrades and cooldown.
  | { type: 'move'; from: number; to: number }
  // The only command accepted during a wave, since it leaves the maze unchanged.
  | { type: 'upgrade'; cell: number; track: UpgradeTrack }
  // Between waves only, within the item's stock for the palier.
  | { type: 'buy'; item: ShopItem };
// `next-tier` is accepted only once the palier is cleared (victory).
type WaveCommand = { type: 'start-wave' } | { type: 'restart-waves' } | { type: 'next-tier' };
// Takes back the last edit of the current preparation; refused once there is none left.
type UndoCommand = { type: 'undo' };
export type MazeCommand = EditCommand | WaveCommand | UndoCommand;

/** An accepted command and the tick it was given at; between waves, the tick stands still. */
export interface PlayedCommand {
  readonly tick: number;
  readonly command: MazeCommand;
}

export interface EnemyView extends Point {
  id: number;
  species: SpeciesId;
  /** Traits it carries, once each, whatever their power. */
  modifiers: readonly ModifierId[];
  hp: number;
  maxHp: number;
  armor: number;
  slowed: boolean;
  nextCheckpoint: number;
  /** State of its capacity; absent for a monster without one. */
  ability?: AbilityView;
}

interface Tower {
  readonly kind: TowerKind;
  readyAt: number;
  levels: TowerLevels;
  /** Useful damage dealt since the tower was built; moving keeps it, selling drops it. */
  damageTotal: number;
  /** Useful damage dealt during the current wave, or the last one between waves. */
  damageWave: number;
}

/** Everything an edit can change between waves, as it was just before that edit. */
interface Snapshot {
  // Edits replace these three instead of changing them, so keeping the reference is enough.
  readonly map: MazeMap;
  readonly placed: Set<number>;
  readonly nav: Navigation;
  /** Copies, in firing order: a tower sold or moved gets back its levels, damage and turn. */
  readonly towers: Map<number, Tower>;
  readonly gold: number;
  readonly goldSpent: number;
  readonly goldRefunded: number;
  readonly stock: Record<ShopItem, number>;
  readonly towerSlots: number;
  readonly wallPacks: number;
  readonly routeWear: boolean;
}

export interface TowerView {
  readonly kind: TowerKind;
  readonly levels: TowerLevels;
  readonly damageTotal: number;
  readonly damageWave: number;
}

export type StructureView = { readonly type: 'wall' } | ({ readonly type: 'tower' } & TowerView);

export interface Shot {
  readonly cell: number;
  readonly kind: TowerKind;
  /** The enemy hit, or the centre of the area for a shot without a target limit. */
  readonly target: Point;
}

/** A kill (the monster respawns in place, +lives) or an exit (the monster leaves, −lives). */
export interface CombatOutcome {
  readonly kind: 'kill' | 'exit';
  readonly point: Point;
  readonly enemy: number;
  readonly species: SpeciesId;
  /** Lives gained (kill) or lost (exit); an exit can cost less than the monster's value at low lives. */
  readonly lives: number;
}

/** A jump made this tick: where it started, each cell centre passed on the route, where it ended. */
export interface Jump {
  readonly enemy: number;
  readonly path: readonly Point[];
}

/** Counters for the wave in progress, or for the last wave played. */
export interface WaveTally {
  readonly kills: number;
  readonly exits: number;
  readonly livesGained: number;
  readonly livesLost: number;
}

export interface RunStats {
  readonly phase: Phase;
  readonly lives: number;
  /** Waves completed over the whole run, every palier included. */
  readonly completed: number;
  /** Useful damage of the run: every tower's and the route's. */
  readonly damage: number;
  readonly gold: number;
  /** Palier being played, from 1. */
  readonly tier: number;
  /** Waves started on the current palier. */
  readonly wave: number;
  /** Towers allowed on the map: the base limit plus the slots bought. */
  readonly towerLimit: number;
  /** Walls allowed on the map: the base limit plus the packs bought. */
  readonly wallLimit: number;
  /** Whether the route wears monsters down, once bought. */
  readonly routeWear: boolean;
  /** Health the route wore off during the current wave, or the last one between waves. */
  readonly routeDamageWave: number;
  /** Health the route wore off since the run began, part of `damage`. */
  readonly routeDamageTotal: number;
  /** What is left of each shop item for the current palier. */
  readonly shopStock: Readonly<Record<ShopItem, number>>;
  readonly active: number;
  readonly waiting: number;
  readonly finished: number;
  readonly killed: number;
  readonly livesGained: number;
  readonly livesLost: number;
  readonly waveTally: WaveTally;
  /** Gold debited by accepted commands since the run began: builds, demolitions, upgrades, purchases. */
  readonly goldSpent: number;
  /** Gold returned by removals since the run began; wave rewards are not refunds. */
  readonly goldRefunded: number;
}

/** Where a run begins, and where a restart takes it back: just before `wave` (from 1) of `tier`. */
export interface RunStart {
  readonly tier: number;
  readonly wave: number;
  /** `GAME.startingLives` when absent: how many a real run would have left depends on how it was played. */
  readonly lives?: number;
}

/** Absorbs rounding when a move ends on a cell centre. */
const EPSILON = 1e-9;

function within(a: Point, b: Point, radius: number): boolean {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= radius ** 2;
}

/** What a monster arrived at: a plain cell, the checkpoint it was due at, or the exit. */
type Reached = 'cell' | 'checkpoint' | 'exit';

const EMPTY_TALLY: WaveTally = { kills: 0, exits: 0, livesGained: 0, livesLost: 0 };

/** A shop holding `paliers` paliers' worth of every item; an item sold once per run has its single stock. */
function fullShop(paliers = 1): Record<ShopItem, number> {
  return Object.fromEntries((Object.keys(SHOP) as ShopItem[])
    .map(item => [item, SHOP_ITEMS[item].stock * (SHOP_ITEMS[item].oncePerRun ? 1 : paliers)])) as Record<ShopItem, number>;
}

export class MazeWorld {
  private outcomes: CombatOutcome[] = [];
  private jumps: Jump[] = [];
  private phase: Phase = 'preparation';
  private lives: number = GAME.startingLives;
  private completed = 0;
  private damage = 0;
  private schedule: Spawn[] = [];
  private waveStartedAt = 0;
  private readonly originalMap: MazeMap;
  private currentMap: MazeMap;
  private readonly waypoints: readonly number[];
  /** Route length of the generated map, before anything is built or demolished. */
  readonly naturalDistance: number;
  private placed = new Set<number>();
  private towers = new Map<number, Tower>();
  private nav: Navigation;
  private edits = 0;
  private restarts = 0;
  private gold: number = ECONOMY.startingGold;
  private enemies: Monster[] = [];
  private tick = 0;
  private tier = 1;
  private wave = 0;
  private towerSlots = 0;
  private wallPacks = 0;
  private routeWear = false;
  private routeDamageWave = 0;
  private routeDamageTotal = 0;
  private stock = fullShop();
  private pending = 0;
  private nextSpawnAt = 0;
  private nextId = 0;
  private finished = 0;
  private killed = 0;
  private livesGained = 0;
  private livesLost = 0;
  private tally: WaveTally = EMPTY_TALLY;
  private goldSpent = 0;
  private goldRefunded = 0;
  /** One snapshot per edit of the current preparation, latest last; empty outside of it. */
  private history: Snapshot[] = [];
  private log: PlayedCommand[] = [];

  /**
   * Plays `waves` in order, the game's own by default; tests pass waves of their own.
   * `start` skips ahead to try a later wave, on an empty map with everything earned so far unspent.
   */
  constructor(map: MazeMap, private readonly waves: readonly Wave[] = WAVES, private readonly start?: RunStart) {
    if (start) {
      const { tier, wave, lives = GAME.startingLives } = start;
      if (![tier, wave, lives].every(value => Number.isInteger(value) && value >= 1) || wave > waves.length) {
        throw new RangeError('A run starts on an existing wave, with at least one life.');
      }
    }
    this.originalMap = map;
    this.currentMap = map;
    this.waypoints = itinerary(map);
    const nav = buildNavigation(map, this.placed);
    if (!nav) throw new Error('The map must have a complete route.');
    this.nav = nav;
    this.naturalDistance = nav.distance;
    this.applyStart();
  }

  get combatOutcomes(): readonly CombatOutcome[] { return this.outcomes; }
  /** Jumps made during the last step. */
  get combatJumps(): readonly Jump[] { return this.jumps; }
  get map(): MazeMap { return this.currentMap; }
  get obstacles(): ReadonlySet<number> { return this.placed; }
  get navigation(): Navigation { return this.nav; }
  get revision(): number { return this.edits; }
  get runRevision(): number { return this.restarts; }
  /** Simulation ticks played since the run began; they only advance during a wave. */
  get ticks(): number { return this.tick; }
  /** Whether the run skipped ahead or chose its lives, unlike a player's. */
  get customStart(): boolean { return this.start !== undefined; }
  /** Every command accepted since the run began: with the map, all it takes to play the run again. */
  get commands(): readonly PlayedCommand[] { return this.log; }
  /** Whether an edit of the current preparation can still be taken back. */
  get canUndo(): boolean { return this.history.length > 0; }
  /** Waves in a palier. */
  get wavesPerTier(): number { return this.waves.length; }

  towerAt(cell: number): TowerKind | undefined {
    return this.towers.get(cell)?.kind;
  }

  /** The wall or tower on a cell, with its upgrade levels for a tower. */
  structureAt(cell: number): StructureView | undefined {
    const tower = this.towers.get(cell);
    if (tower) return { type: 'tower', ...this.view(tower) };
    return this.placed.has(cell) ? { type: 'wall' } : undefined;
  }

  /** Every tower with its cell, in build order. */
  towerViews(): ({ readonly cell: number } & TowerView)[] {
    return [...this.towers].map(([cell, tower]) => ({ cell, ...this.view(tower) }));
  }

  get structureCounts(): { readonly walls: number; readonly towers: number } {
    return { walls: this.placed.size - this.towers.size, towers: this.towers.size };
  }

  /** Rocks demolished since the run began. */
  get rocksBroken(): number {
    return this.originalMap.terrain.size - this.currentMap.terrain.size;
  }

  get towerLimit(): number {
    return LIMITS.towers + this.towerSlots;
  }

  get wallLimit(): number {
    return LIMITS.walls + this.wallPacks * SHOP.wallPack.walls;
  }

  /** Share of its maximum health the current maze would wear off a monster, bought or not. */
  get routeWearShare(): number {
    return routeWearShare(this.naturalDistance, this.nav.distance);
  }

  previewBuy(item: ShopItem): EditResult {
    return this.proposeBuy(item).result;
  }

  previewMove(from: number, to: number): EditResult {
    return this.propose({ type: 'move', from, to }).result;
  }

  previewUpgrade(cell: number, track: UpgradeTrack): EditResult {
    return this.proposeUpgrade(cell, track).result;
  }

  stats(): RunStats {
    return {
      phase: this.phase, lives: this.lives, completed: this.completed, damage: this.damage,
      gold: this.gold,
      tier: this.tier,
      wave: this.wave,
      towerLimit: this.towerLimit,
      wallLimit: this.wallLimit,
      routeWear: this.routeWear,
      routeDamageWave: this.routeDamageWave,
      routeDamageTotal: this.routeDamageTotal,
      shopStock: { ...this.stock },
      active: this.enemies.length,
      waiting: this.pending,
      finished: this.finished,
      killed: this.killed,
      livesGained: this.livesGained,
      livesLost: this.livesLost,
      waveTally: this.tally,
      goldSpent: this.goldSpent,
      goldRefunded: this.goldRefunded,
    };
  }

  preview(tool: EditTool, cell: number, tower?: TowerKind): EditResult {
    const command: EditCommand = tool === 'place' ? { type: tool, cell, tower } : { type: tool, cell };
    return this.propose(command).result;
  }

  dispatch(command: EditCommand): EditResult;
  dispatch(command: WaveCommand | UndoCommand): boolean;
  dispatch(command: MazeCommand): EditResult | boolean;
  dispatch(command: MazeCommand): EditResult | boolean {
    const result = this.apply(command);
    // A restart opens a new run: it empties the log instead of joining it.
    if (command.type === 'restart-waves') this.log = [];
    else if (result === true || result === 'ok') this.log.push({ tick: this.tick, command });
    return result;
  }

  private apply(command: MazeCommand): EditResult | boolean {
    if (command.type === 'restart-waves') { this.resetCombat(); return true; }
    if (command.type === 'undo') return this.undo();
    if (command.type === 'next-tier') {
      if (this.phase !== 'victory') return false;
      // Everything built, bought and earned stays; only the waves and the shop start over.
      this.tier++;
      this.wave = 0;
      for (const item of Object.keys(SHOP) as ShopItem[]) {
        if (!SHOP_ITEMS[item].oncePerRun) this.stock[item] = SHOP_ITEMS[item].stock;
      }
      this.phase = 'preparation';
      this.edits++;
      return true;
    }
    if (command.type === 'start-wave') {
      const wave = this.waves[this.wave];
      if (!wave || this.phase !== 'preparation') return false;
      this.history = [];
      this.schedule = waveSchedule(wave);
      this.wave++;
      this.phase = 'wave';
      this.tally = EMPTY_TALLY;
      this.routeDamageWave = 0;
      for (const tower of this.towers.values()) tower.damageWave = 0;
      this.pending = this.schedule.length;
      this.waveStartedAt = this.tick + 1;
      this.nextSpawnAt = this.waveStartedAt + this.schedule[0].tick;
      return true;
    }

    if (command.type === 'buy') {
      const proposal = this.proposeBuy(command.item);
      if (proposal.result === 'ok') {
        this.record();
        this.spend(proposal.cost);
        this.stock[command.item]--;
        this.deliver(command.item);
        this.edits++;
      }
      return proposal.result;
    }

    if (command.type === 'upgrade') {
      const proposal = this.proposeUpgrade(command.cell, command.track);
      if (proposal.result === 'ok') {
        this.record();
        this.spend(proposal.cost);
        proposal.tower.levels = { ...proposal.tower.levels, [command.track]: proposal.tower.levels[command.track] + 1 };
        this.edits++;
      }
      return proposal.result;
    }

    const proposal = this.propose(command);
    if (proposal.result === 'ok') {
      this.record();
      if (proposal.goldChange < 0) this.spend(-proposal.goldChange);
      else {
        this.gold += proposal.goldChange;
        this.goldRefunded += proposal.goldChange;
      }
      this.currentMap = proposal.map;
      this.placed = proposal.obstacles;
      this.nav = proposal.nav;
      if (command.type === 'remove') this.towers.delete(command.cell);
      else if (command.type === 'place' && command.tower) {
        this.towers.set(command.cell, { kind: command.tower, readyAt: this.tick, levels: { damage: 0, speed: 0 }, damageTotal: 0, damageWave: 0 });
      } else if (command.type === 'move') {
        const tower = this.towers.get(command.from);
        if (tower) {
          this.towers.delete(command.from);
          this.towers.set(command.to, tower);
        }
      }
      this.edits++;
    }
    return proposal.result;
  }

  step(): Shot[] {
    this.outcomes = [];
    this.jumps = [];
    if (this.phase !== 'wave') return [];
    this.tick++;
    while (this.pending > 0 && this.tick >= this.nextSpawnAt) this.spawnEnemy();
    const survivors: Monster[] = [];
    for (const enemy of this.enemies) {
      enemy.previous = this.position(enemy);
      if (this.advance(enemy)) survivors.push(enemy);
      if (this.lives <= 0) {
        this.phase = 'defeat';
        this.pending = 0;
        this.schedule = [];
        this.enemies = [];
        return [];
      }
    }
    this.enemies = survivors;
    const shots = this.attack();
    if (this.pending === 0 && this.enemies.length === 0) {
      this.gold += waveReward(this.tier);
      this.completed++;
      this.phase = this.wave === this.waves.length ? 'victory' : 'preparation';
    }
    return shots;
  }

  enemyViews(alpha = 1): EnemyView[] {
    return this.enemies.map((enemy) => {
      const current = this.position(enemy);
      return {
        id: enemy.id,
        species: enemy.species,
        modifiers: enemy.modifiers,
        hp: enemy.hp,
        maxHp: enemy.maxHp,
        armor: enemy.stats.armor,
        slowed: this.tick < enemy.slowedUntil,
        x: enemy.previous.x + (current.x - enemy.previous.x) * alpha,
        y: enemy.previous.y + (current.y - enemy.previous.y) * alpha,
        nextCheckpoint: enemy.nextCheckpoint,
        ability: enemy.ability(this.tick),
      };
    });
  }

  private resetCombat(): void {
    this.outcomes = [];
    this.jumps = [];
    this.history = [];
    this.restarts++;
    this.edits++;
    this.currentMap = this.originalMap;
    this.placed = new Set();
    this.towers.clear();
    this.nav = buildNavigation(this.map, this.placed)!;
    this.phase = 'preparation';
    this.damage = 0;
    this.schedule = [];
    this.nextSpawnAt = 0;
    this.waveStartedAt = 0;
    this.enemies = [];
    this.tick = 0;
    this.towerSlots = 0;
    this.wallPacks = 0;
    this.routeWear = false;
    this.routeDamageWave = 0;
    this.routeDamageTotal = 0;
    this.pending = 0;
    this.nextId = 0;
    this.finished = 0;
    this.killed = 0;
    this.livesGained = 0;
    this.livesLost = 0;
    this.tally = EMPTY_TALLY;
    this.goldSpent = 0;
    this.goldRefunded = 0;
    this.applyStart();
  }

  /** Progress, purse and shop at the start of the run, as if every wave before it had been cleared. */
  private applyStart(): void {
    const { tier, wave, lives } = this.start ?? { tier: 1, wave: 1 };
    this.tier = tier;
    this.wave = wave - 1;
    this.completed = (tier - 1) * this.waves.length + this.wave;
    this.gold = ECONOMY.startingGold + this.wave * waveReward(tier);
    for (let skipped = 1; skipped < tier; skipped++) this.gold += this.waves.length * waveReward(skipped);
    this.lives = lives ?? GAME.startingLives;
    // Skipped paliers leave their stock on sale: a real run could have bought it along the way.
    this.stock = fullShop(tier);
  }

  /** Call once an edit is accepted, before applying it. An upgrade bought during a wave is final. */
  private record(): void {
    if (this.phase !== 'preparation') return;
    this.history.push({
      map: this.currentMap,
      placed: this.placed,
      nav: this.nav,
      towers: new Map([...this.towers].map(([cell, tower]) => [cell, { ...tower }])),
      gold: this.gold,
      goldSpent: this.goldSpent,
      goldRefunded: this.goldRefunded,
      stock: { ...this.stock },
      towerSlots: this.towerSlots,
      wallPacks: this.wallPacks,
      routeWear: this.routeWear,
    });
  }

  private undo(): boolean {
    const last = this.history.pop();
    if (!last) return false;
    this.currentMap = last.map;
    this.placed = last.placed;
    this.nav = last.nav;
    this.towers = last.towers;
    this.gold = last.gold;
    this.goldSpent = last.goldSpent;
    this.goldRefunded = last.goldRefunded;
    this.stock = last.stock;
    this.towerSlots = last.towerSlots;
    this.wallPacks = last.wallPacks;
    this.routeWear = last.routeWear;
    // The revision still moves forward: the display has to redraw the maze.
    this.edits++;
    return true;
  }

  /** Applies a bought item for the rest of the run. */
  private deliver(item: ShopItem): void {
    switch (item) {
      case 'towerSlot': this.towerSlots++; break;
      case 'wallPack': this.wallPacks++; break;
      case 'routeWear': this.routeWear = true; break;
    }
  }

  private spend(cost: number): void {
    this.gold -= cost;
    this.goldSpent += cost;
  }

  private spawnEnemy(): void {
    const spawn = this.schedule[this.schedule.length - this.pending];
    this.enemies.push(createMonster(this.nextId++, spawn, this.map.spawn, cellPoint(this.map, this.map.spawn), this.tier));
    this.pending--;
    this.nextSpawnAt = this.pending > 0 ? this.waveStartedAt + this.schedule[this.schedule.length - this.pending].tick : Infinity;
  }

  private attack(): Shot[] {
    const shots: Shot[] = [];
    if (this.towers.size === 0 || this.enemies.length === 0) return shots;

    const targets = this.enemies.map((enemy) => ({ enemy, position: this.position(enemy) }));
    // A monster killed this tick respawns at once but cannot be hit again until the next tick.
    const downed = new Set<Monster>();
    const wounded = new Set<Monster>();
    for (const [cell, tower] of this.towers) {
      if (this.tick < tower.readyAt) continue;
      const { damage, range, shotsPerSecond, targets: limit, splash } = towerStats(TOWERS[tower.kind], tower.levels);
      const origin = cellPoint(this.map, cell);
      // The explosion and the freeze have no target limit: they hit every enemy in their area. The
      // explosion is centred on the tower, the snowball on the first enemy in range, in spawn order.
      const aimed = splash === undefined ? undefined
        : targets.find(({ enemy, position }) => !downed.has(enemy) && within(position, origin, range));
      if (splash !== undefined && !aimed) continue;
      const center = aimed?.position ?? origin;
      const radius = splash ?? range;
      const hit: Hit = tower.kind === 'freeze'
        ? { damage, slowedUntil: this.tick + Math.ceil(TOWERS.freeze.slowSeconds * SIMULATION.tickRate) }
        : { damage };
      let hits = 0;
      // Enemies stay in spawn order. Later towers skip monsters killed earlier in the tick.
      for (const { enemy, position } of targets) {
        if (downed.has(enemy) || !within(position, center, radius)) continue;
        const { dealt, killed } = enemy.takeDamage(hit);
        this.damage += dealt;
        tower.damageTotal += dealt;
        tower.damageWave += dealt;
        if (dealt > 0) wounded.add(enemy);
        if (killed) {
          downed.add(enemy);
          this.onKill(enemy, position);
        }
        if (limit !== undefined) shots.push({ cell, kind: tower.kind, target: position });
        if (++hits === limit) break;
      }
      if (hits > 0) {
        if (limit === undefined) shots.push({ cell, kind: tower.kind, target: center });
        tower.readyAt = this.tick + Math.ceil(SIMULATION.tickRate / shotsPerSecond);
      }
    }
    // Only once every tower has fired is it known which wounded monsters live through the tick.
    for (const enemy of wounded) if (!downed.has(enemy)) enemy.survive(this.tick);
    return shots;
  }

  /** Overkill is lost: the monster comes back stronger, unslowed, on the same cell and course. */
  private onKill(enemy: Monster, position: Point): void {
    enemy.respawn();
    this.killed++;
    const gained = enemy.stats.lives;
    this.lives += gained;
    this.livesGained += gained;
    this.tally = { ...this.tally, kills: this.tally.kills + 1, livesGained: this.tally.livesGained + gained };
    this.outcomes.push({ kind: 'kill', point: position, enemy: enemy.id, species: enemy.species, lives: gained });
  }

  private view(tower: Tower): TowerView {
    return { kind: tower.kind, levels: tower.levels, damageTotal: tower.damageTotal, damageWave: tower.damageWave };
  }

  private proposeUpgrade(cell: number, track: UpgradeTrack):
    | { result: 'ok'; cost: number; tower: Tower }
    | { result: Exclude<EditResult, 'ok'> } {
    if (this.phase !== 'preparation' && this.phase !== 'wave') return { result: 'locked' };
    const tower = this.towers.get(cell);
    if (!tower) return { result: 'no-tower' };
    const cost = upgradeCost(tower.levels[track]);
    if (this.gold < cost) return { result: 'gold' };
    return { result: 'ok', cost, tower };
  }

  private proposeBuy(item: ShopItem): { result: 'ok'; cost: number } | { result: Exclude<EditResult, 'ok'> } {
    if (this.phase !== 'preparation') return { result: 'locked' };
    if (this.stock[item] <= 0) return { result: 'sold-out' };
    const { cost } = SHOP[item];
    if (this.gold < cost) return { result: 'gold' };
    return { result: 'ok', cost };
  }

  /** Checks that a cell can receive a structure: on the map, free, and not a waypoint or rock. */
  private freeCell(cell: number): Exclude<EditResult, 'ok'> | undefined {
    if (this.waypoints.includes(cell)) return 'waypoint';
    if (this.map.terrain.has(cell)) return 'terrain';
    if (this.placed.has(cell)) return 'occupied';
    if (this.enemies.some((enemy) => enemy.cell === cell || enemy.nextCell === cell)) return 'enemy';
    return undefined;
  }

  private inBounds(cell: number): boolean {
    return Number.isInteger(cell) && cell >= 0 && cell < this.map.width * this.map.height;
  }

  private propose(command: Exclude<EditCommand, { type: 'upgrade' | 'buy' }>):
    | { result: 'ok'; goldChange: number; map: MazeMap; obstacles: Set<number>; nav: Navigation }
    | { result: Exclude<EditResult, 'ok'> } {
    if (this.phase !== 'preparation') return { result: 'locked' };
    let map = this.map;
    const obstacles = new Set(this.placed);
    let goldChange = 0;

    if (command.type === 'move') {
      const { from, to } = command;
      if (!this.inBounds(from) || !this.inBounds(to)) return { result: 'bounds' };
      if (!this.placed.has(from)) return { result: 'empty' };
      const blocked = this.freeCell(to);
      if (blocked) return { result: blocked };
      obstacles.delete(from);
      obstacles.add(to);
    } else {
      const { cell } = command;
      if (!this.inBounds(cell)) return { result: 'bounds' };
      if (this.waypoints.includes(cell)) return { result: 'waypoint' };
      const rock = this.map.terrain.has(cell);
      if (rock && command.type !== 'break-rock') return { result: 'terrain' };

      if (command.type === 'break-rock') {
        if (!rock) return { result: 'no-rock' };
        goldChange = -ECONOMY.rockRemovalCost;
        const terrain = new Set(map.terrain);
        terrain.delete(cell);
        map = { ...map, terrain };
      } else if (command.type === 'remove') {
        if (!this.placed.has(cell)) return { result: 'empty' };
        goldChange = this.towers.has(cell) ? TOWER_REFUND : ECONOMY.wallRefund;
        obstacles.delete(cell);
      } else {
        const tower = command.type === 'place' ? command.tower : undefined;
        const blocked = this.freeCell(cell);
        if (blocked) return { result: blocked };
        const { walls, towers } = this.structureCounts;
        if (tower ? towers >= this.towerLimit : walls >= this.wallLimit) return { result: 'limit' };
        goldChange = -(tower ? ECONOMY.towerCost : ECONOMY.wallCost);
        obstacles.add(cell);
      }
    }
    if (this.gold + goldChange < 0) return { result: 'gold' };

    const nav = buildNavigation(map, obstacles);
    if (!nav) return { result: 'route' };

    // An enemy finishes its current step before following the replacement field.
    for (const enemy of this.enemies) {
      if (nav.fields[enemy.nextCheckpoint][enemy.nextCell ?? enemy.cell] < 0) {
        return { result: 'stranded' };
      }
    }
    return { result: 'ok', goldChange, map, obstacles, nav };
  }

  /** Moves a monster for one tick; false once it has left through the exit. */
  private advance(enemy: Monster): boolean {
    const jump = enemy.takeJump();
    return jump > 0 ? this.jump(enemy, jump) : this.walk(enemy);
  }

  private walk(enemy: Monster): boolean {
    // Spends time rather than distance, since the speed may change at every cell centre.
    let ticks = 1;
    while (ticks > 0) {
      this.faceNextCell(enemy);
      // Read at every cell: a monster worn to death comes back unslowed.
      const slow = this.tick < enemy.slowedUntil ? 1 - TOWERS.freeze.slowFraction : 1;
      const speed = enemy.cellsPerSecond / SIMULATION.tickRate * slow;
      const remaining = 1 - enemy.progress;
      if (speed * ticks + EPSILON < remaining) {
        enemy.progress += speed * ticks;
        break;
      }
      ticks -= remaining / speed;
      if (this.enterNextCell(enemy) === 'exit') return false;
    }
    return true;
  }

  /** Jumps along the route, however it bends, without going past the next required waypoint. */
  private jump(enemy: Monster, cells: number): boolean {
    const path = [this.position(enemy)];
    let left = cells;
    let reached: Reached = 'cell';
    while (left > EPSILON && reached === 'cell') {
      this.faceNextCell(enemy);
      const remaining = 1 - enemy.progress;
      if (left + EPSILON < remaining) {
        enemy.progress += left;
        path.push(this.position(enemy));
        break;
      }
      left -= remaining;
      reached = this.enterNextCell(enemy);
      path.push(cellPoint(this.map, enemy.cell));
    }
    this.jumps.push({ enemy: enemy.id, path });
    // It appears at its destination: nothing to interpolate from where it was.
    enemy.previous = path[path.length - 1];
    return reached !== 'exit';
  }

  /** At a cell centre, picks the neighbor to head for. */
  private faceNextCell(enemy: Monster): void {
    if (enemy.nextCell !== undefined) return;
    const next = nextStep(this.map, this.nav.fields[enemy.nextCheckpoint], enemy.cell);
    if (next === undefined) throw new Error('An enemy must be able to reach its next target.');
    enemy.nextCell = next;
    const from = cellPoint(this.map, enemy.cell);
    const to = cellPoint(this.map, next);
    enemy.depart({ x: to.x - from.x, y: to.y - from.y });
  }

  /**
   * Arrives at the centre of the cell it was heading for, worn by the route on the way, then
   * validating it if it is the next waypoint.
   */
  private enterNextCell(enemy: Monster): Reached {
    enemy.cell = enemy.nextCell!;
    enemy.nextCell = undefined;
    enemy.progress = 0;
    if (this.routeWear) this.wearDown(enemy);
    if (enemy.cell !== this.waypoints[enemy.nextCheckpoint + 1]) return 'cell';
    enemy.nextCheckpoint++;
    if (enemy.nextCheckpoint < this.nav.fields.length) return 'checkpoint';
    this.finished++;
    const lost = Math.min(this.lives, enemy.stats.lives);
    this.outcomes.push({ kind: 'exit', point: cellPoint(this.map, this.map.exit), enemy: enemy.id, species: enemy.species, lives: lost });
    this.lives -= lost;
    this.livesLost += lost;
    this.tally = { ...this.tally, exits: this.tally.exits + 1, livesLost: this.tally.livesLost + lost };
    return 'exit';
  }

  /**
   * Spreads the route's wear over all its cells, as a share of the health of the life under
   * way. It can kill like a tower, but it is not a hit: it triggers no capacity.
   */
  private wearDown(enemy: Monster): void {
    const share = this.routeWearShare / this.nav.distance;
    if (share === 0) return;
    const { dealt, killed } = enemy.wear(enemy.maxHp * share);
    this.damage += dealt;
    this.routeDamageWave += dealt;
    this.routeDamageTotal += dealt;
    // The cell reached is where it dies and comes back.
    if (killed) this.onKill(enemy, cellPoint(this.map, enemy.cell));
  }

  private position(enemy: Monster): Point {
    const from = cellPoint(this.map, enemy.cell);
    if (enemy.nextCell === undefined) return from;
    const to = cellPoint(this.map, enemy.nextCell);
    return {
      x: from.x + (to.x - from.x) * enemy.progress,
      y: from.y + (to.y - from.y) * enemy.progress,
    };
  }
}
