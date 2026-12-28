import { describe, expect, it } from 'vitest';
import { GAME, MODIFIERS, SIMULATION, SPECIES, TOWERS } from '../src/game/config';
import type { ModifierId, MonsterSpec, SpeciesId, StatChange } from '../src/game/config';
import { ARCHETYPE_CLASSES, createMonster, monsterStats, respawnHp } from '../src/game/monster';
import type { MonsterStats } from '../src/game/monster';
import { PLAIN } from './helpers';

const ID = 0;
const CELL = 0;
const ORIGIN = { x: 0, y: 0 };
const KIND = PLAIN;
const DAMAGE = TOWERS.short.damage;
const SLOW_UNTIL = Math.ceil(TOWERS.freeze.slowSeconds * SIMULATION.tickRate);

const SPECIES_IDS = Object.keys(SPECIES) as SpeciesId[];
const MODIFIER_IDS = Object.keys(MODIFIERS) as ModifierId[];

function monster(spec: SpeciesId | MonsterSpec = KIND) {
  return createMonster(ID, typeof spec === 'string' ? { species: spec } : spec, CELL, ORIGIN);
}

/** The change a modifier makes at its default power. */
function defaultChange(id: ModifierId): StatChange {
  return MODIFIERS[id].effect(MODIFIERS[id].power);
}

/** Stats after one change: factors multiplied in, additions added, health rounded up. */
function changed(base: MonsterStats, change: StatChange): MonsterStats {
  return {
    hp: Math.ceil(base.hp * (change.hpFactor ?? 1)),
    cellsPerSecond: base.cellsPerSecond * (change.speedFactor ?? 1),
    speedFactor: base.speedFactor * (change.speedFactor ?? 1),
    lives: base.lives + (change.lives ?? 0),
    armor: base.armor + (change.armor ?? 0),
  };
}

describe('Monster', () => {
  it('starts with the stats of its species, absent values taking their default', () => {
    for (const species of SPECIES_IDS) {
      const created = monster(species);
      expect(created.stats).toEqual({
        hp: SPECIES[species].hp,
        cellsPerSecond: SPECIES[species].cellsPerSecond,
        speedFactor: 1,
        lives: SPECIES[species].lives ?? GAME.defaultMonsterLives,
        armor: SPECIES[species].armor ?? 0,
      });
      expect(created).toMatchObject({ species, hp: SPECIES[species].hp, slowedUntil: 0, cell: CELL, previous: ORIGIN });
    }
  });

  it('is built as the class of its species archetype', () => {
    for (const species of SPECIES_IDS) {
      expect(monster(species)).toBeInstanceOf(ARCHETYPE_CLASSES[SPECIES[species].archetype]);
    }
  });

  it('removes the damage of a non-lethal hit and survives', () => {
    const target = monster();
    expect(target.takeDamage({ damage: DAMAGE })).toEqual({ dealt: DAMAGE, killed: false });
    expect(target.hp).toBe(SPECIES[KIND].hp - DAMAGE);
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
    const grown = Math.ceil(SPECIES[KIND].hp * GAME.respawnHpGrowth);
    expect(grown).toBeGreaterThan(SPECIES[KIND].hp);
    expect(target).toMatchObject({ hp: grown, maxHp: grown, deaths: 1, slowedUntil: 0, cell: CELL, previous: ORIGIN });
  });

  it('grows its health at every respawn without changing its species stats', () => {
    const target = monster();
    let previous = target.maxHp;
    for (let deaths = 1; deaths <= 5; deaths++) {
      target.respawn();
      expect(target.maxHp).toBe(respawnHp(SPECIES[KIND].hp, deaths));
      expect(target.maxHp).toBeGreaterThan(previous);
      previous = target.maxHp;
    }
    expect(target.stats.hp).toBe(SPECIES[KIND].hp);
  });
});

describe('Monster modifiers', () => {
  it('applies each modifier at its default power to every species', () => {
    for (const species of SPECIES_IDS) {
      const base = monsterStats({ species });
      for (const id of MODIFIER_IDS) {
        expect(monsterStats({ species, modifiers: [id] })).toEqual(changed(base, defaultChange(id)));
      }
    }
  });

  it('reads a bare modifier as the modifier at its default power', () => {
    for (const id of MODIFIER_IDS) {
      expect(monsterStats({ species: KIND, modifiers: [[id, MODIFIERS[id].power]] }))
        .toEqual(monsterStats({ species: KIND, modifiers: [id] }));
    }
  });

  it('applies a modifier at a chosen power, without a new modifier', () => {
    const base = monsterStats({ species: KIND });
    for (const id of MODIFIER_IDS) {
      const power = MODIFIERS[id].power * 2;
      const stats = monsterStats({ species: KIND, modifiers: [[id, power]] });
      expect(stats).toEqual(changed(base, MODIFIERS[id].effect(power)));
      expect(stats).not.toEqual(monsterStats({ species: KIND, modifiers: [id] }));
    }
  });

  it('gives the same stats whatever the order of the modifiers', () => {
    const forward = monsterStats({ species: KIND, modifiers: MODIFIER_IDS });
    const backward = monsterStats({ species: KIND, modifiers: [...MODIFIER_IDS].reverse() });
    expect(backward).toEqual(forward);
  });

  it('stacks a repeated modifier', () => {
    for (const id of MODIFIER_IDS) {
      const once = monsterStats({ species: KIND, modifiers: [id] });
      const twice = monsterStats({ species: KIND, modifiers: [id, id] });
      expect(twice.armor - once.armor).toBe(defaultChange(id).armor ?? 0);
      expect(twice.lives - once.lives).toBe(defaultChange(id).lives ?? 0);
    }
  });

  it('keeps every species playable under every modifier', () => {
    for (const species of SPECIES_IDS) {
      for (const id of MODIFIER_IDS) {
        const { hp, cellsPerSecond, lives, armor } = monsterStats({ species, modifiers: [id] });
        expect(hp).toBeGreaterThanOrEqual(1);
        expect(cellsPerSecond).toBeGreaterThan(0);
        expect(lives).toBeGreaterThanOrEqual(1);
        expect(armor).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('names each modifier it carries once, in order, whatever its power', () => {
    expect(monster(KIND).modifiers).toEqual([]);
    const [first, ...others] = MODIFIER_IDS;
    const target = monster({ species: KIND, modifiers: [first, ...others, [first, MODIFIERS[first].power * 2]] });
    expect(target.modifiers).toEqual(MODIFIER_IDS);
  });

  it('keeps respawn growth on the modified health', () => {
    const spec: MonsterSpec = { species: KIND, modifiers: MODIFIER_IDS };
    const target = monster(spec);
    target.respawn();
    expect(target.maxHp).toBe(respawnHp(monsterStats(spec).hp, 1));
  });
});

describe('Monster armor', () => {
  const ARMORED = SPECIES_IDS.find(species => (SPECIES[species].armor ?? 0) > 0)!;

  it('has an armored species in the bestiary', () => {
    expect(ARMORED).toBeDefined();
  });

  it('removes its armor from every hit', () => {
    const target = monster(ARMORED);
    const { armor, hp } = target.stats;
    const damage = armor + hp / 2;
    expect(target.takeDamage({ damage })).toEqual({ dealt: damage - armor, killed: false });
    expect(target.hp).toBe(hp - (damage - armor));
  });

  it('absorbs a hit no stronger than its armor, which still slows it', () => {
    const target = monster(ARMORED);
    const { armor, hp } = target.stats;
    expect(target.takeDamage({ damage: armor, slowedUntil: SLOW_UNTIL })).toEqual({ dealt: 0, killed: false });
    expect(target.hp).toBe(hp);
    expect(target.slowedUntil).toBe(SLOW_UNTIL);
  });

  it('applies armor before overkill', () => {
    const target = monster(ARMORED);
    const { armor } = target.stats;
    target.hp = DAMAGE;
    expect(target.takeDamage({ damage: armor + DAMAGE })).toEqual({ dealt: DAMAGE, killed: true });
  });

  it('adds the armor of a modifier to an unarmored species', () => {
    const id = MODIFIER_IDS.find(m => (defaultChange(m).armor ?? 0) > 0)!;
    const unarmored = SPECIES_IDS.find(species => (SPECIES[species].armor ?? 0) === 0)!;
    const target = monster({ species: unarmored, modifiers: [id] });
    expect(target.stats.armor).toBe(defaultChange(id).armor);
    expect(target.takeDamage({ damage: DAMAGE + target.stats.armor }).dealt).toBe(DAMAGE);
  });
});
