import { describe, expect, it } from 'vitest';
import { GAME, MONSTERS, monsterLives, SIMULATION, TOWERS } from '../src/game/config';
import type { MonsterKind } from '../src/game/config';
import { createMonster, respawnHp } from '../src/game/monster';

const ID = 0;
const CELL = 0;
const ORIGIN = { x: 0, y: 0 };
const KIND: MonsterKind = 'heavy';
const DAMAGE = TOWERS.short.damage;
const SLOW_UNTIL = Math.ceil(TOWERS.freeze.slowSeconds * SIMULATION.tickRate);

function monster(kind: MonsterKind = KIND) {
  return createMonster(ID, kind, CELL, ORIGIN);
}

describe('Monster', () => {
  it('starts with the stats and fixed lives of its kind', () => {
    for (const kind of Object.keys(MONSTERS) as MonsterKind[]) {
      const created = monster(kind);
      expect(created.stats).toEqual({ hp: MONSTERS[kind].hp, cellsPerSecond: MONSTERS[kind].cellsPerSecond, lives: monsterLives(kind) });
      expect(created).toMatchObject({ kind, hp: MONSTERS[kind].hp, slowedUntil: 0, cell: CELL, previous: ORIGIN });
    }
  });

  it('removes the damage of a non-lethal hit and survives', () => {
    const target = monster();
    expect(target.takeDamage({ damage: DAMAGE })).toEqual({ dealt: DAMAGE, killed: false });
    expect(target.hp).toBe(MONSTERS[KIND].hp - DAMAGE);
  });

  it('loses overkill: a lethal hit deals only the remaining health', () => {
    const target = monster();
    const remaining = DAMAGE / 2;
    target.hp = remaining;
    expect(target.takeDamage({ damage: DAMAGE })).toEqual({ dealt: remaining, killed: true });
    expect(target.hp).toBe(0);
  });

  it('is slowed by a surviving hit but not by a lethal one', () => {
    const survivor = monster();
    survivor.takeDamage({ damage: DAMAGE, slowedUntil: SLOW_UNTIL });
    expect(survivor.slowedUntil).toBe(SLOW_UNTIL);

    const victim = monster();
    victim.hp = DAMAGE;
    victim.takeDamage({ damage: DAMAGE, slowedUntil: SLOW_UNTIL });
    expect(victim.slowedUntil).toBe(0);
  });

  it('respawns at a higher full health and unslowed, keeping its place', () => {
    const target = monster();
    target.takeDamage({ damage: DAMAGE, slowedUntil: SLOW_UNTIL });
    target.respawn();
    const grown = Math.ceil(MONSTERS[KIND].hp * GAME.respawnHpGrowth);
    expect(grown).toBeGreaterThan(MONSTERS[KIND].hp);
    expect(target).toMatchObject({ hp: grown, maxHp: grown, deaths: 1, slowedUntil: 0, cell: CELL, previous: ORIGIN });
  });

  it('grows its health at every respawn without changing its kind stats', () => {
    const target = monster();
    let previous = target.maxHp;
    for (let deaths = 1; deaths <= 5; deaths++) {
      target.respawn();
      expect(target.maxHp).toBe(respawnHp(MONSTERS[KIND].hp, deaths));
      expect(target.maxHp).toBeGreaterThan(previous);
      previous = target.maxHp;
    }
    expect(target.stats.hp).toBe(MONSTERS[KIND].hp);
  });
});
