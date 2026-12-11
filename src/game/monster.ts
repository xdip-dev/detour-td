import { GAME, MONSTERS, monsterLives } from './config';
import type { MonsterKind } from './config';
import type { Point } from './grid';

/** Effective stats of one monster, fixed at creation from its kind. */
export interface MonsterStats {
  readonly hp: number;
  readonly cellsPerSecond: number;
  /** Lives returned by a kill and lost on an exit; fixed per kind, whatever the wave. */
  readonly lives: number;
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

export function monsterStats(kind: MonsterKind): MonsterStats {
  const { hp, cellsPerSecond } = MONSTERS[kind];
  return { hp, cellsPerSecond, lives: monsterLives(kind) };
}

/**
 * One monster on the map. It owns its health and how hits change it; the world owns
 * the consequences of a kill (lives, respawn, outcomes) and the movement along the route.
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

  constructor(readonly id: number, readonly kind: MonsterKind, readonly stats: MonsterStats, cell: number, position: Point) {
    this.hp = stats.hp;
    this.maxHp = stats.hp;
    this.cell = cell;
    this.previous = position;
  }

  takeDamage(hit: Hit): HitResult {
    const dealt = Math.min(hit.damage, this.hp);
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

export function createMonster(id: number, kind: MonsterKind, cell: number, position: Point): Monster {
  return new Monster(id, kind, monsterStats(kind), cell, position);
}
