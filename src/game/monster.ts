import { GAME, MODIFIERS, SPECIES, tierHpFactor } from './config';
import type { ArchetypeId, ModifierId, ModifierRef, MonsterSpec, SpeciesId, StatChange } from './config';
import type { Point } from './grid';

/** Effective stats of one monster, fixed at creation from its species and modifiers. */
export interface MonsterStats {
  readonly hp: number;
  readonly cellsPerSecond: number;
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
  return {
    hp: Math.ceil(species.hp * product('hpFactor') * tierHpFactor(tier)),
    cellsPerSecond: species.cellsPerSecond * product('speedFactor'),
    lives: (species.lives ?? GAME.defaultMonsterLives) + sum('lives'),
    armor: (species.armor ?? 0) + sum('armor'),
  };
}

/**
 * One monster on the map, with the behavior of the `walker` archetype. It owns its health
 * and how hits change it; the world owns the consequences of a kill (lives, respawn,
 * outcomes) and the movement along the route. Another archetype is a subclass that
 * overrides what it does differently.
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

  /** Armor is removed from the hit first; a fully absorbed hit still slows a survivor. */
  takeDamage(hit: Hit): HitResult {
    const dealt = Math.min(Math.max(0, hit.damage - this.stats.armor), this.hp);
    this.hp -= dealt;
    const killed = this.hp === 0;
    if (!killed && hit.slowedUntil !== undefined) this.slowedUntil = hit.slowedUntil;
    return { dealt, killed };
  }

  /** Back stronger after a kill: unslowed, keeping its place and course, at a higher full health. */
  respawn(): void {
    this.deaths++;
    this.maxHp = respawnHp(this.stats.hp, this.deaths);
    this.hp = this.maxHp;
    this.slowedUntil = 0;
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
export const ARCHETYPE_CLASSES: Readonly<Record<ArchetypeId, MonsterClass>> = { walker: Monster };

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
