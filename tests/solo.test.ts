import { describe, expect, it } from 'vitest';
import { ECONOMY, GAME, MONSTERS, monsterLives, SIMULATION, TOWERS, WAVES, waveSchedule } from '../src/game/config';
import { generateMap } from '../src/game/generation';
import type { MazeMap } from '../src/game/grid';
import { createMonster } from '../src/game/monster';
import type { Monster } from '../src/game/monster';
import { MazeWorld } from '../src/game/world';

function map(length = 80): MazeMap {
  return { width: length, height: 3, seed: 'test', version: 1, terrain: new Set([length * 3 - 1]),
    spawn: 0, checkpoints: [length - 3, length - 2, length - 1], exit: length * 2 - 1 };
}
function steps(world: MazeWorld, n: number) { for (let i = 0; i < n; i++) world.step(); }
function finish(world: MazeWorld) {
  for (let i = 0; i < 30000 && world.stats().phase === 'wave'; i++) world.step();
  expect(world.stats().phase).not.toBe('wave');
}
// Isolated combat fixtures put enemies at exact positions and HP to test boundary rules.
// The public command/step API still drives all gameplay under test.
type Internals = {
  tick: number; lives: number; pending: number;
  enemies: Monster[];
  towers: Map<number, { kind: keyof typeof TOWERS; readyAt: number; levels: { damage: number; speed: number }; damageTotal: number; damageWave: number }>;
};
const NO_LEVELS = { damage: 0, speed: 0 };
function state(world: MazeWorld) { return world as unknown as Internals; }
function enemy(id: number, x: number, hp: number = MONSTERS.heavy.hp, kind: keyof typeof MONSTERS = 'heavy') {
  return Object.assign(createMonster(id, kind, x, { x, y: 0 }), { hp });
}
function combat(kind: keyof typeof TOWERS) {
  const world = new MazeWorld(map());
  expect(world.dispatch({ type: 'place', cell: 81, tower: kind })).toBe('ok');
  world.dispatch({ type: 'start-wave' });
  world.step();
  state(world).enemies = [];
  state(world).towers.get(81)!.readyAt = 0;
  return world;
}

describe('solo lifecycle', () => {
  it('locks every edit immediately, during gaps and while no steps run (pause)', () => {
    const world = new MazeWorld(map());
    world.dispatch({ type: 'place', cell: 81, tower: 'long' });
    world.dispatch({ type: 'start-wave' });
    for (const advance of [0, 1, 1]) {
      steps(world, advance);
      const before = world.stats(), nav = world.navigation, terrain = world.map, revision = world.revision;
      for (const type of ['place', 'remove', 'break-rock'] as const) {
        expect(world.preview(type, 81)).toBe('locked');
        expect(world.dispatch({ type, cell: 81 })).toBe('locked');
      }
      expect(world.stats()).toEqual(before);
      expect(world.navigation).toBe(nav);
      expect(world.map).toBe(terrain);
      expect(world.revision).toBe(revision);
      expect(world.towerAt(81)).toBe('long');
      state(world).enemies = []; // An interval with no active enemies must remain locked.
    }
  });

  it('preserves the layout between waves, awards once, and freezes defeat without a reward', () => {
    const world = new MazeWorld(map(8));
    world.dispatch({ type: 'place', cell: 16 });
    world.dispatch({ type: 'start-wave' });
    finish(world);
    expect(world.stats()).toMatchObject({ phase: 'preparation', lives: 12, completed: 1, finished: 8, gold: 74,
      waveTally: { kills: 0, exits: 8, livesGained: 0, livesLost: 8 } });
    const before = world.stats(); steps(world, 100);
    expect(world.stats()).toEqual(before);
    expect(world.dispatch({ type: 'remove', cell: 16 })).toBe('ok');
    world.dispatch({ type: 'start-wave' }); finish(world);
    expect(world.stats()).toMatchObject({ phase: 'defeat', lives: 0, completed: 1, finished: 20, gold: 75, livesLost: 20 });
    const final = world.stats(); steps(world, 100);
    expect(world.dispatch({ type: 'start-wave' })).toBe(false);
    expect(world.dispatch({ type: 'place', cell: 16 })).toBe('locked');
    expect(world.stats()).toEqual(final);
  });

  it('restores rocks, budget, navigation, counters and cooldowns without auto-launch', () => {
    const original = map(); const world = new MazeWorld(original);
    world.dispatch({ type: 'break-rock', cell: 239 });
    world.dispatch({ type: 'place', cell: 81, tower: 'freeze' });
    world.dispatch({ type: 'place', cell: 82 });
    world.dispatch({ type: 'start-wave' }); steps(world, 60);
    expect(world.stats().damage).toBeGreaterThan(0);
    world.dispatch({ type: 'restart-waves' });
    expect(world.stats()).toEqual(new MazeWorld(original).stats());
    expect(world.map).toEqual(original);
    expect(world.obstacles.size).toBe(0);
    expect(world.towerAt(81)).toBeUndefined();
    expect(world.enemyViews()).toEqual([]);
    steps(world, 100); expect(world.stats().wave).toBe(0);
    world.dispatch({ type: 'start-wave' }); world.step();
    expect(world.enemyViews()[0]).toMatchObject({ id: 0, hp: MONSTERS.standard.hp, slowed: false });
  });

  it('wins only after every wave completes, with defeat taking priority on the last escape', () => {
    for (const survives of [true, false]) {
      const world = new MazeWorld(map(8));
      const total = WAVES.reduce((sum, wave) => sum + waveSchedule(wave).reduce((s, spawn) => s + monsterLives(spawn.monster), 0), 0);
      state(world).lives = total + (survives ? 1 : 0);
      for (let i = 0; i < WAVES.length; i++) {
        expect(world.dispatch({ type: 'start-wave' })).toBe(true);
        finish(world);
      }
      expect(world.stats()).toMatchObject({ phase: survives ? 'victory' : 'defeat', completed: WAVES.length - (survives ? 0 : 1),
        gold: ECONOMY.startingGold + ECONOMY.waveReward * (WAVES.length - (survives ? 0 : 1)) });
      const result = world.stats(); steps(world, 300);
      expect(world.stats()).toEqual(result);
      expect(world.dispatch({ type: 'start-wave' })).toBe(false);
      world.dispatch({ type: 'restart-waves' });
      expect(world.stats().lives).toBe(GAME.startingLives);
    }
  });
});

describe('useful damage and tower roles', () => {
  it('caps overkill across multiple towers and counts each kill once, for one life and no gold', () => {
    const world = combat('long');
    state(world).towers.set(82, { kind: 'long', readyAt: 0, levels: NO_LEVELS, damageTotal: 0, damageWave: 0 });
    state(world).enemies = [enemy(100, 1, 0.5)];
    const before = world.stats();
    expect(world.step()).toHaveLength(1);
    expect(world.stats().damage - before.damage).toBe(0.5);
    expect(world.stats().gold - before.gold).toBe(0);
    expect(world.stats().killed - before.killed).toBe(1);
    expect(world.stats().lives - before.lives).toBe(monsterLives('heavy'));
    expect(world.stats().livesGained - before.livesGained).toBe(1);
    expect(world.stats().waveTally.kills - before.waveTally.kills).toBe(1);
    // The overkill is not carried over to the new life.
    expect(world.enemyViews()).toMatchObject([{ id: 100, hp: MONSTERS.heavy.hp }]);
  });

  it('returns each monster kind its own lives on a kill, one by default', () => {
    expect(['standard', 'fast', 'heavy', 'brute', 'boss'].map(k => monsterLives(k as keyof typeof MONSTERS))).toEqual([1, 1, 1, 3, 10]);
    for (const kind of ['brute', 'boss'] as const) {
      const world = combat('long');
      state(world).towers.set(82, { kind: 'long', readyAt: 0, levels: NO_LEVELS, damageTotal: 0, damageWave: 0 });
      state(world).enemies = [enemy(100, 1, 0.5, kind)];
      const before = world.stats();
      world.step();
      expect(world.stats().lives - before.lives).toBe(monsterLives(kind));
      expect(world.stats().waveTally.livesGained - before.waveTally.livesGained).toBe(monsterLives(kind));
      expect(world.combatOutcomes).toMatchObject([{ kind: 'kill', enemy: 100, lives: monsterLives(kind) }]);
      expect(world.enemyViews()).toMatchObject([{ id: 100, hp: MONSTERS[kind].hp }]);
    }
  });

  it('fires one blast centered on the tower and hits only enemies in range, once each', () => {
    const world = combat('short');
    const { damage } = TOWERS.short;
    // The tower stands on (1, 1); enemies stand on (x, 0).
    const near = enemy(100, 2, damage / 2);
    const opposite = enemy(101, 0);
    const outside = enemy(102, 3);
    state(world).enemies = [near, opposite, outside];
    const before = world.stats();
    expect(world.step()).toEqual([{ cell: 81, kind: 'short', target: { x: 1, y: 1 } }]);
    expect(world.stats().damage - before.damage).toBe(damage / 2 + damage);
    expect(world.stats().killed - before.killed).toBe(1);
    expect(world.enemyViews()).toMatchObject([
      { id: 100, hp: MONSTERS.heavy.hp },
      { id: 101, hp: MONSTERS.heavy.hp - damage },
      { id: 102, hp: MONSTERS.heavy.hp },
    ]);
    expect(world.step()).toEqual([]);
  });

  it('reports simultaneous escapes and kills separately, and stops before attacking on lethal escape', () => {
    for (const lives of [1, 2]) {
      const world = combat('long');
      state(world).lives = lives;
      state(world).enemies = [
        Object.assign(enemy(100, 79), { nextCheckpoint: 3, nextCell: 159, progress: 0.99 }),
        enemy(101, 1, 0.5),
      ];
      const before = world.stats(); world.step();
      expect(world.combatOutcomes.map(e => e.kind)).toEqual(lives === 1 ? ['exit'] : ['exit', 'kill']);
      expect(world.stats().damage - before.damage).toBe(lives === 1 ? 0 : 0.5);
      // The exit is applied first: a kill in the same tick cannot save a run at zero lives.
      expect(world.stats()).toMatchObject(lives === 1
        ? { phase: 'defeat', lives: 0, killed: before.killed, livesGained: before.livesGained }
        : { phase: 'wave', lives: 2, killed: before.killed + 1 });
      expect(world.stats().gold).toBe(before.gold);
    }
  });

  it('respawns a killed monster in place, at full health and unslowed, on the same course', () => {
    const world = combat('long');
    const target = Object.assign(enemy(100, 1, 1), { nextCell: 2, progress: 0.4, nextCheckpoint: 0, slowedUntil: 1000 });
    state(world).enemies = [target];
    world.step();
    const [respawned] = state(world).enemies;
    expect(respawned).toBe(target);
    expect(respawned).toMatchObject({ id: 100, hp: MONSTERS.heavy.hp, cell: 1, nextCell: 2, nextCheckpoint: 0, slowedUntil: 0 });
    expect(world.enemyViews()[0].slowed).toBe(false);
    const { x, y } = world.enemyViews(1)[0];
    expect(world.combatOutcomes).toEqual([{ kind: 'kill', point: { x, y }, enemy: 100, lives: 1 }]);
    // It moves at base speed again.
    state(world).towers.clear(); world.step();
    expect(world.enemyViews()[0].x - x).toBeCloseTo(MONSTERS.heavy.cellsPerSecond / SIMULATION.tickRate);
  });

  it('keeps a respawned monster out of reach for the rest of the tick, then targetable again', () => {
    const world = combat('long');
    state(world).towers.set(82, { kind: 'long', readyAt: 0, levels: NO_LEVELS, damageTotal: 0, damageWave: 0 });
    state(world).towers.set(83, { kind: 'short', readyAt: 0, levels: NO_LEVELS, damageTotal: 0, damageWave: 0 });
    state(world).enemies = [enemy(100, 2, 1)];
    const before = world.stats();
    expect(world.step().map(shot => shot.cell)).toEqual([81]);
    expect(world.stats().damage - before.damage).toBe(1);
    expect(world.stats().killed - before.killed).toBe(1);
    expect(world.enemyViews()[0].hp).toBe(MONSTERS.heavy.hp);
    // Only the first tower fired; the others hit it on the next tick.
    expect(state(world).towers.get(82)!.readyAt).toBe(0);
    expect(state(world).towers.get(83)!.readyAt).toBe(0);
    world.step();
    expect(world.enemyViews()[0].hp).toBe(MONSTERS.heavy.hp - TOWERS.long.damage - TOWERS.short.damage);
  });

  it('multishot chooses two distinct targets', () => {
    const world = combat('dual');
    state(world).enemies = [enemy(100, 1), enemy(101, 2), enemy(102, 3)];
    const shots = world.step();
    expect(shots).toHaveLength(2);
    expect(shots[0].target).not.toEqual(shots[1].target);
    const hp = MONSTERS.heavy.hp;
    expect(world.enemyViews().map(e => e.hp)).toEqual([hp - 3, hp - 3, hp]);
  });

  it('refreshes a nonstacking slow, expires exactly, and does not alter spawns', () => {
    const world = combat('freeze');
    state(world).enemies = [enemy(100, 1, 100)];
    world.step();
    const base = MONSTERS.heavy.cellsPerSecond / SIMULATION.tickRate;
    let previous = world.enemyViews()[0].x;
    world.step();
    expect(world.enemyViews()[0].x - previous).toBeCloseTo(base * 0.65);
    state(world).towers.get(81)!.readyAt = 0;
    const oldExpiry = state(world).enemies[0].slowedUntil;
    world.step();
    expect(state(world).enemies[0].slowedUntil).toBe(oldExpiry + 2);
    state(world).towers.clear();
    const expires = state(world).enemies[0].slowedUntil;
    while (state(world).tick < expires - 1) {
      previous = world.enemyViews()[0].x; world.step();
      expect(world.enemyViews()[0].x - previous).toBeCloseTo(base * 0.65);
    }
    previous = world.enemyViews()[0].x; world.step();
    expect(world.enemyViews()[0].slowed).toBe(false);
    expect(world.enemyViews()[0].x - previous).toBeCloseTo(base);
    expect(world.stats().waiting).toBe(WAVES[0].groups[0].count - 2);
  });

  it('credits each tower its own useful damage, per wave and in total, kept on move and dropped on sale', () => {
    const world = new MazeWorld(map());
    expect(world.dispatch({ type: 'place', cell: 81, tower: 'long' })).toBe('ok');
    expect(world.dispatch({ type: 'place', cell: 85, tower: 'dual' })).toBe('ok');
    const credited = () => [81, 85].map((cell) => world.towerAt(cell) && world.structureAt(cell)) as { damageTotal: number; damageWave: number }[];
    expect(credited()).toMatchObject([{ damageTotal: 0, damageWave: 0 }, { damageTotal: 0, damageWave: 0 }]);

    world.dispatch({ type: 'start-wave' });
    finish(world);
    const first = credited();
    expect(first[0].damageTotal).toBeGreaterThan(0);
    expect(first[0].damageWave).toBe(first[0].damageTotal);
    expect(first[0].damageTotal + first[1].damageTotal).toBeCloseTo(world.stats().damage);

    // Moving keeps the tally; the next wave starts its own count.
    expect(world.dispatch({ type: 'move', from: 85, to: 86 })).toBe('ok');
    expect(world.structureAt(86)).toMatchObject({ damageTotal: first[1].damageTotal });
    const scoreBefore = world.stats().damage;
    world.dispatch({ type: 'start-wave' });
    expect(world.structureAt(81)).toMatchObject({ damageWave: 0, damageTotal: first[0].damageTotal });
    finish(world);
    const long = world.structureAt(81) as { damageTotal: number; damageWave: number };
    const dual = world.structureAt(86) as { damageTotal: number; damageWave: number };
    expect(long.damageTotal).toBeCloseTo(first[0].damageTotal + long.damageWave);
    expect(long.damageWave + dual.damageWave).toBeCloseTo(world.stats().damage - scoreBefore);

    // Selling and rebuilding starts from zero.
    expect(world.stats().phase).toBe('preparation');
    expect(world.dispatch({ type: 'remove', cell: 81 })).toBe('ok');
    expect(world.dispatch({ type: 'place', cell: 81, tower: 'long' })).toBe('ok');
    expect(world.structureAt(81)).toMatchObject({ damageTotal: 0, damageWave: 0 });
  });

  it('keeps damage to exited enemies in the final score', () => {
    const world = combat('long');
    state(world).enemies = [enemy(100, 1)];
    world.step(); const damage = world.stats().damage;
    state(world).towers.clear(); finish(world);
    expect(world.stats().finished).toBeGreaterThan(0);
    expect(world.stats().damage).toBe(damage);
  });
});

describe('lives from kills and exits', () => {
  it('costs one life per exit, removes the monster, and ends the wave once all have exited', () => {
    const world = new MazeWorld(map(8));
    world.dispatch({ type: 'start-wave' });
    let exits = 0;
    while (world.stats().phase === 'wave') {
      world.step();
      const out = world.combatOutcomes.filter(o => o.kind === 'exit').length;
      exits += out;
      if (out > 0) expect(world.stats().lives).toBe(GAME.startingLives - exits * monsterLives('standard'));
    }
    expect(exits).toBe(8);
    expect(world.stats()).toMatchObject({ phase: 'preparation', active: 0, waiting: 0, finished: 8 });
  });

  it('balances each wave as kills minus monsters, with the wave reward once and none on defeat', () => {
    const world = new MazeWorld(map());
    world.dispatch({ type: 'place', cell: 81, tower: 'long' });
    world.dispatch({ type: 'place', cell: 85, tower: 'dual' });
    const gold = world.stats().gold;
    world.dispatch({ type: 'start-wave' }); finish(world);
    const { waveTally, lives, livesGained, livesLost } = world.stats();
    expect(waveTally.kills).toBeGreaterThan(0);
    expect(waveTally.exits).toBe(waveSchedule(WAVES[0]).length);
    expect(lives - GAME.startingLives).toBe(waveTally.kills - waveSchedule(WAVES[0]).length);
    expect(livesGained - livesLost).toBe(lives - GAME.startingLives);
    expect(world.stats().gold).toBe(gold + ECONOMY.waveReward);
    steps(world, 50);
    expect(world.stats().gold).toBe(gold + ECONOMY.waveReward);

    state(world).lives = 1;
    world.dispatch({ type: 'remove', cell: 81 }); world.dispatch({ type: 'remove', cell: 85 });
    const before = world.stats().gold;
    world.dispatch({ type: 'start-wave' }); finish(world);
    expect(world.stats()).toMatchObject({ phase: 'defeat', lives: 0, gold: before, completed: 1 });
  });

  it('restarts at starting lives with every counter cleared', () => {
    const world = new MazeWorld(map());
    world.dispatch({ type: 'place', cell: 81, tower: 'long' });
    world.dispatch({ type: 'place', cell: 85, tower: 'dual' });
    world.dispatch({ type: 'start-wave' }); finish(world);
    expect(world.stats().livesGained).toBeGreaterThan(0);
    world.dispatch({ type: 'restart-waves' });
    expect(world.stats()).toMatchObject({ lives: GAME.startingLives, killed: 0, finished: 0, livesGained: 0, livesLost: 0,
      waveTally: { kills: 0, exits: 0, livesGained: 0, livesLost: 0 } });
  });
});

describe('schedule and determinism', () => {
  it('has exactly seven waves and an explicitly interleaved finale', () => {
    expect(WAVES).toHaveLength(7);
    expect(WAVES.map(w => waveSchedule(w).length)).toEqual([8, 12, 10, 24, 36, 3, 1]);
    expect(waveSchedule(WAVES[4]).slice(0, 6)).toEqual([
      { monster: 'standard', tick: 0 }, { monster: 'fast', tick: 12 }, { monster: 'heavy', tick: 24 },
      { monster: 'standard', tick: 36 }, { monster: 'fast', tick: 48 }, { monster: 'heavy', tick: 60 },
    ]);
    expect(MONSTERS.brute).toEqual({ hp: MONSTERS.heavy.hp * 2, cellsPerSecond: MONSTERS.standard.cellsPerSecond, lives: 3 });
    expect(MONSTERS.boss).toEqual({ hp: MONSTERS.heavy.hp * 10, cellsPerSecond: MONSTERS.heavy.cellsPerSecond, lives: 10 });
    expect(WAVES.slice(5).map(w => waveSchedule(w).map(s => s.monster))).toEqual([['brute', 'brute', 'brute'], ['boss']]);
    const world = new MazeWorld(map(8)); state(world).lives = 200;
    for (const wave of WAVES) {
      world.dispatch({ type: 'start-wave' });
      for (let tick = 0; tick <= waveSchedule(wave).at(-1)!.tick; tick++) {
        world.step();
        expect(world.stats().waiting).toBe(waveSchedule(wave).filter(s => s.tick > tick).length);
      }
      expect(world.stats().phase).toBe('wave'); finish(world);
    }
  });

  it('same seed and commands yield the same result at every combat speed and with pauses', () => {
    const run = (speed: number) => {
      const world = new MazeWorld(generateMap('LIME-019'));
      for (const kind of ['long', 'dual', 'freeze', 'short'] as const) {
        for (let cell = 0; cell < 432; cell++) {
          if (world.preview('place', cell, kind) === 'ok') { world.dispatch({ type: 'place', cell, tower: kind }); break; }
        }
      }
      while (world.stats().phase === 'preparation') {
        world.dispatch({ type: 'start-wave' });
        let limit = 30000;
        while (world.stats().phase === 'wave' && limit-- > 0) {
          const paused = world.stats(); expect(world.stats()).toEqual(paused);
          steps(world, speed);
        }
        expect(limit).toBeGreaterThan(0);
      }
      return world.stats();
    };
    const reference = run(1);
    for (const speed of [2, 5, 10]) expect(run(speed)).toEqual(reference);
  });
});
