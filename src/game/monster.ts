import { BLINK, CHARGE, GAME, MODIFIERS, SIMULATION, SPECIES, tierHpFactor } from './config';
import type { ArchetypeId, ModifierId, ModifierRef, MonsterSpec, SpeciesId, StatChange } from './config';
import type { Point } from './grid';

/** Effective stats of one monster, fixed at creation from its species and modifiers. */
export interface MonsterStats {
  readonly hp: number;
  /** Walking speed, modifiers included; where a charge starts from. */
  readonly cellsPerSecond: number;
  /** What the modifiers multiply every speed by. */
  readonly speedFactor: number;
  /** Lives returned by a kill and lost on an exit. */
  readonly lives: number;
  /** Damage removed from every hit. */
  readonly armor: number;
}

/** What a tower delivers to one monster. */
export interface Hit {
  readonly damage: number;
  /** Tick until which a surviving monster is slowed. A kill clears the slow instead. */
  readonly slowedUntil?: number;
}

export interface HitResult {
  /** Damage actually removed; overkill is lost. */
  readonly dealt: number;
  readonly killed: boolean;
}

/** Health below this is what rounding left of an exact kill. */
const HP_EPSILON = 1e-6;

/** What a monster's capacity is doing, for display. */
export type AbilityView =
  /** `momentum` goes from 0 (starting speed) to 1 (full charge); `heading` is a unit grid step. */
  | { readonly kind: 'charge'; readonly momentum: number; readonly heading: Point }
  | { readonly kind: 'blink'; readonly ready: boolean };

/** The modifier a ref names and the power it applies at: its own, or the modifier's default. */
export function resolveModifier(ref: ModifierRef): { readonly id: ModifierId; readonly power: number } {
  return typeof ref === 'string' ? { id: ref, power: MODIFIERS[ref].power } : { id: ref[0], power: ref[1] };
}

/**
 * Resolves a spec into final stats on a palier (1 by default): the species' values, with every
 * modifier's factors and the palier's health factor multiplied in, and the modifiers'
 * additions summed. Health rounds up, like at respawn.
 */
export function monsterStats(spec: MonsterSpec, tier = 1): MonsterStats {
  const species = SPECIES[spec.species];
  const changes = (spec.modifiers ?? []).map(ref => {
    const { id, power } = resolveModifier(ref);
    return MODIFIERS[id].effect(power);
  });
  const product = (key: 'hpFactor' | 'speedFactor') => changes.reduce((f, change: StatChange) => f * (change[key] ?? 1), 1);
  const sum = (key: 'armor' | 'lives') => changes.reduce((total, change: StatChange) => total + (change[key] ?? 0), 0);
  const speedFactor = product('speedFactor');
  return {
    hp: Math.ceil(species.hp * product('hpFactor') * tierHpFactor(tier)),
    cellsPerSecond: species.cellsPerSecond * speedFactor,
    speedFactor,
    lives: (species.lives ?? GAME.defaultMonsterLives) + sum('lives'),
    armor: (species.armor ?? 0) + sum('armor'),
  };
}

/**
 * One monster on the map, with the behavior of the `walker` archetype. It owns its health
 * and how hits change it; the world owns the consequences of a kill (lives, respawn,
 * outcomes) and the movement along the route, at the speed and with the jumps the monster
 * asks for. Another archetype is a subclass that overrides what it does differently.
 */
export class Monster {
  hp: number;
  /** Health it starts each life with; grows at every respawn. */
  maxHp: number;
  /** Times it was killed and came back. */
  deaths = 0;
  slowedUntil = 0;
  cell: number;
  nextCell?: number;
  progress = 0;
  nextCheckpoint = 0;
  previous: Point;

  /**
   * `modifiers` names the traits it carries, once each, for display; their powers are
   * already in `stats`.
   */
  constructor(
    readonly id: number,
    readonly species: SpeciesId,
    readonly modifiers: readonly ModifierId[],
    readonly stats: MonsterStats,
    cell: number,
    position: Point,
  ) {
    this.hp = stats.hp;
    this.maxHp = stats.hp;
    this.cell = cell;
    this.previous = position;
  }

  /** Current speed before any slow. */
  get cellsPerSecond(): number { return this.stats.cellsPerSecond; }

  /** Leaves a cell centre towards a neighboring cell; `heading` is the unit grid step taken. */
  depart(_heading: Point): void {}

  /** Outlived every hit of a tick, at least one of which removed health. */
  survive(_tick: number): void {}

  /** Cells to jump along the route instead of walking this tick, once per jump; 0 to walk. */
  takeJump(): number { return 0; }

  ability(_tick: number): AbilityView | undefined { return undefined; }

  /** Armor is removed from the hit first; a fully absorbed hit still slows a survivor. */
  takeDamage(hit: Hit): HitResult {
    const result = this.lose(Math.max(0, hit.damage - this.stats.armor));
    if (!result.killed && hit.slowedUntil !== undefined) this.slowedUntil = hit.slowedUntil;
    return result;
  }

  /** Health worn off by the route: no hit, so armor, slow and capacities play no part. */
  wear(amount: number): HitResult {
    return this.lose(amount);
  }

  private lose(amount: number): HitResult {
    let dealt = Math.min(amount, this.hp);
    this.hp -= dealt;
    if (this.hp < HP_EPSILON) {
      dealt += this.hp;
      this.hp = 0;
    }
    return { dealt, killed: this.hp === 0 };
  }

  /** Back stronger after a kill: unslowed, keeping its place and course, at a higher full health. */
  respawn(): void {
    this.deaths++;
    this.maxHp = respawnHp(this.stats.hp, this.deaths);
    this.hp = this.maxHp;
    this.slowedUntil = 0;
  }
}

/** Speeds up on every cell crossed straight ahead; only a change of direction breaks the charge. */
export class Charger extends Monster {
  private heading?: Point;
  /** Cell centres crossed without turning since the charge started. */
  private straight = 0;

  override get cellsPerSecond(): number {
    return Math.min(this.stats.cellsPerSecond + this.straight * CHARGE.speedPerCell * this.stats.speedFactor, this.topSpeed);
  }

  private get topSpeed(): number {
    return Math.max(this.stats.cellsPerSecond, CHARGE.maxCellsPerSecond * this.stats.speedFactor);
  }

  override depart(heading: Point): void {
    this.straight = this.heading?.x === heading.x && this.heading.y === heading.y ? this.straight + 1 : 0;
    this.heading = heading;
  }

  override ability(): AbilityView | undefined {
    if (!this.heading) return undefined;
    const base = this.stats.cellsPerSecond;
    const momentum = this.topSpeed > base ? (this.cellsPerSecond - base) / (this.topSpeed - base) : 0;
    return { kind: 'charge', momentum, heading: this.heading };
  }
}

const BLINK_COOLDOWN_TICKS = Math.ceil(BLINK.cooldownSeconds * SIMULATION.tickRate);

/** Jumps ahead on the tick after a wound it survived, then recharges. Respawning changes neither. */
export class Blinker extends Monster {
  /** First tick whose hits can trigger a jump again. */
  private readyAt = 0;
  private jumping = false;

  override survive(tick: number): void {
    if (tick < this.readyAt) return;
    this.jumping = true;
    this.readyAt = tick + BLINK_COOLDOWN_TICKS;
  }

  override takeJump(): number {
    const cells = this.jumping ? BLINK.cells : 0;
    this.jumping = false;
    return cells;
  }

  override ability(tick: number): AbilityView {
    // Towers have already fired on `tick`: the next hit comes one tick later at the earliest.
    return { kind: 'blink', ready: tick + 1 >= this.readyAt };
  }
}

/** Full health after `deaths` respawns: ceil(base × growth^deaths). */
export function respawnHp(baseHp: number, deaths: number): number {
  return Math.ceil(baseHp * GAME.respawnHpGrowth ** deaths);
}

type MonsterClass = new (
  id: number, species: SpeciesId, modifiers: readonly ModifierId[], stats: MonsterStats, cell: number, position: Point,
) => Monster;

/** The class behind each archetype: an archetype added to the config needs one here. */
export const ARCHETYPE_CLASSES: Readonly<Record<ArchetypeId, MonsterClass>> = {
  walker: Monster, charger: Charger, blinker: Blinker,
};

/**
 * The only way monsters enter the game: builds the class of the species' archetype
 * with the stats resolved from the spec on the palier being played (1 by default).
 */
export function createMonster(id: number, spec: MonsterSpec, cell: number, position: Point, tier = 1): Monster {
  const ArchetypeClass = ARCHETYPE_CLASSES[SPECIES[spec.species].archetype];
  return new ArchetypeClass(id, spec.species, modifierIds(spec), monsterStats(spec, tier), cell, position);
}

/** The modifiers a spec names, once each in their first order, whatever their power. */
export function modifierIds(spec: MonsterSpec): ModifierId[] {
  return [...new Set((spec.modifiers ?? []).map(ref => resolveModifier(ref).id))];
}
