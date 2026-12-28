import { describe, expect, it } from 'vitest';
import { ECONOMY, GAME, MODIFIERS, SIMULATION, SPECIES, TOWERS, UPGRADES, WAVES, waveSchedule } from '../src/game/config';
import type { ModifierId, MonsterSpec, SpeciesId, Wave } from '../src/game/config';
import { generateMap } from '../src/game/generation';
import type { MazeMap } from '../src/game/grid';
import { createMonster, monsterStats, respawnHp } from '../src/game/monster';
import type { Monster } from '../src/game/monster';
import { MazeWorld } from '../src/game/world';
import { PLAIN } from './helpers';

function map(length = 80): MazeMap {
  return { width: length, height: 3, seed: 'test', terrain: new Set([length * 3 - 1]),
    spawn: 0, checkpoints: [length - 3, length - 2, length - 1], exit: length * 2 - 1 };
}
// Rule tests play waves of their own, so rebalancing the game's WAVES never breaks them;
// only the checks of the real waves and the determinism run read those.
const TEST_WAVES: readonly Wave[] = [
  { groups: [{ species: PLAIN, count: 4, startTick: 0, intervalTicks: 36 }] },
  { groups: [
    { species: PLAIN, count: 2, startTick: 10, intervalTicks: 30 },
    { species: PLAIN, count: 2, startTick: 0, intervalTicks: 30 },
  ] },
  // A third wave, so a run can still prepare after two.
  { groups: [{ species: PLAIN, count: 1, startTick: 0, intervalTicks: 0 }] },
];
const TEST_SPAWNS = TEST_WAVES.flatMap(waveSchedule);
/** Lives every monster of `waves` costs if it exits. */
function exitCost(waves: readonly Wave[]): number {
  return waves.flatMap(waveSchedule).reduce((sum, spawn) => sum + monsterStats(spawn).lives, 0);
}
function steps(world: MazeWorld, n: number) { for (let i = 0; i < n; i++) world.step(); }
function finish(world: MazeWorld) {
  for (let i = 0; i < 30000 && world.stats().phase === 'wave'; i++) world.step();
  expect(world.stats().phase).not.toBe('wave');
}
// Isolated combat fixtures put enemies at exact positions and HP to test boundary rules.
// The public command/step API still drives all gameplay under test.
type Internals = {
  tick: number; lives: number; gold: number; pending: number;
  enemies: Monster[];
  towers: Map<number, { kind: keyof typeof TOWERS; readyAt: number; levels: { damage: number; speed: number }; damageTotal: number; damageWave: number }>;
};
const NO_LEVELS = { damage: 0, speed: 0 };
function state(world: MazeWorld) { return world as unknown as Internals; }
/** Enough health to outlive every hit of a scenario. */
const STURDY = 1_000_000;
function enemy(id: number, x: number, hp: number = SPECIES[PLAIN].hp, species: SpeciesId = PLAIN) {
  return Object.assign(createMonster(id, { species }, x, { x, y: 0 }), { hp });
}
/** Fields that put a monster of the corridor at any x, on its way to the next cell. */
function placeAt(x: number) {
  const cell = Math.floor(x);
  return { cell, nextCell: cell + 1, progress: x - cell, previous: { x, y: 0 }, nextCheckpoint: 0 };
}
/** How far along row 0, on each side, a tower of this range hits from cell 81, one row below x = 1. */
function reach(range: number): number {
  return Math.sqrt(range ** 2 - 1);
}
/** Lives an unmodified monster of this species returns on a kill and costs on an exit. */
function livesOf(species: SpeciesId): number {
  return monsterStats({ species }).lives;
}
/** Raises a tower's damage until its first shot kills any fresh monster of the test waves. */
function overpower(world: MazeWorld, cell: number) {
  const hp = Math.max(...TEST_SPAWNS.map(spawn => monsterStats(spawn).hp));
  const tower = state(world).towers.get(cell)!;
  const level = Math.ceil(Math.log(hp / TOWERS[tower.kind].damage) / Math.log(UPGRADES.damageGrowth));
  tower.levels = { damage: Math.max(0, level), speed: 0 };
}
function combat(kind: keyof typeof TOWERS) {
  const world = new MazeWorld(map(), TEST_WAVES);
  state(world).gold = ECONOMY.towerCost;
  expect(world.dispatch({ type: 'place', cell: 81, tower: kind })).toBe('ok');
  world.dispatch({ type: 'start-wave' });
  world.step();
  state(world).enemies = [];
  state(world).towers.get(81)!.readyAt = 0;
  return world;
}

describe('solo lifecycle', () => {
  it('locks every edit immediately, during gaps and while no steps run (pause)', () => {
    const world = new MazeWorld(map(), TEST_WAVES);
    state(world).gold = ECONOMY.towerCost;
    expect(world.dispatch({ type: 'place', cell: 81, tower: 'long' })).toBe('ok');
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
    const world = new MazeWorld(map(8), TEST_WAVES);
    // Without towers every monster of wave 1 exits; give the run just enough lives to survive it.
    const first = waveSchedule(TEST_WAVES[0]);
    const firstCost = first.reduce((sum, spawn) => sum + monsterStats(spawn).lives, 0);
    state(world).lives = firstCost + 1;
    const purse = ECONOMY.wallCost;
    state(world).gold = purse;
    expect(world.dispatch({ type: 'place', cell: 16 })).toBe('ok');
    world.dispatch({ type: 'start-wave' });
    finish(world);
    expect(world.stats()).toMatchObject({ phase: 'preparation', lives: 1, completed: 1, finished: first.length, gold: purse - ECONOMY.wallCost + ECONOMY.waveReward,
      waveTally: { kills: 0, exits: first.length, livesGained: 0, livesLost: firstCost } });
    const before = world.stats(); steps(world, 100);
    expect(world.stats()).toEqual(before);
    expect(world.dispatch({ type: 'remove', cell: 16 })).toBe('ok');
    world.dispatch({ type: 'start-wave' }); finish(world);
    // The single life left is lost on the first exit of wave 2, which ends the run without a reward.
    expect(world.stats()).toMatchObject({ phase: 'defeat', lives: 0, completed: 1, finished: first.length + 1, gold: purse - ECONOMY.wallCost + ECONOMY.wallRefund + ECONOMY.waveReward, livesLost: firstCost + 1 });
    const final = world.stats(); steps(world, 100);
    expect(world.dispatch({ type: 'start-wave' })).toBe(false);
    expect(world.dispatch({ type: 'place', cell: 16 })).toBe('locked');
    expect(world.stats()).toEqual(final);
  });

  it('restores rocks, budget, navigation, counters and cooldowns without auto-launch', () => {
    const original = map(); const world = new MazeWorld(original, TEST_WAVES);
    state(world).gold = ECONOMY.rockRemovalCost + 2 * ECONOMY.towerCost + ECONOMY.wallCost;
    expect(world.dispatch({ type: 'break-rock', cell: 239 })).toBe('ok');
    expect(world.dispatch({ type: 'place', cell: 81, tower: 'freeze' })).toBe('ok');
    expect(world.dispatch({ type: 'place', cell: 82 })).toBe('ok');
    expect(world.dispatch({ type: 'place', cell: 83, tower: 'long' })).toBe('ok');
    world.dispatch({ type: 'start-wave' }); steps(world, 60);
    expect(world.stats().damage).toBeGreaterThan(0);
    world.dispatch({ type: 'restart-waves' });
    expect(world.stats()).toEqual(new MazeWorld(original, TEST_WAVES).stats());
    expect(world.map).toEqual(original);
    expect(world.obstacles.size).toBe(0);
    expect(world.towerAt(81)).toBeUndefined();
    expect(world.enemyViews()).toEqual([]);
    steps(world, 100); expect(world.stats().wave).toBe(0);
    world.dispatch({ type: 'start-wave' }); world.step();
    expect(world.enemyViews()[0]).toMatchObject({ id: 0, hp: monsterStats(TEST_SPAWNS[0]).hp, slowed: false });
  });

  it('wins only after every wave completes, with defeat taking priority on the last escape', () => {
    for (const survives of [true, false]) {
      const world = new MazeWorld(map(8), TEST_WAVES);
      state(world).lives = exitCost(TEST_WAVES) + (survives ? 1 : 0);
      for (let i = 0; i < TEST_WAVES.length; i++) {
        expect(world.dispatch({ type: 'start-wave' })).toBe(true);
        finish(world);
      }
      expect(world.stats()).toMatchObject({ phase: survives ? 'victory' : 'defeat', completed: TEST_WAVES.length - (survives ? 0 : 1),
        gold: ECONOMY.startingGold + ECONOMY.waveReward * (TEST_WAVES.length - (survives ? 0 : 1)) });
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
    expect(world.stats().lives - before.lives).toBe(livesOf(PLAIN));
    expect(world.stats().livesGained - before.livesGained).toBe(livesOf(PLAIN));
    expect(world.stats().waveTally.kills - before.waveTally.kills).toBe(1);
    // The overkill is not carried over to the new life.
    expect(world.enemyViews()).toMatchObject([{ id: 100, hp: respawnHp(SPECIES[PLAIN].hp, 1) }]);
  });

  it('returns each monster kind its own lives on a kill, one by default', () => {
    for (const kind of Object.keys(SPECIES) as SpeciesId[]) {
      const explicit = SPECIES[kind].lives;
      expect(livesOf(kind)).toBe(explicit ?? GAME.defaultMonsterLives);
      expect(livesOf(kind)).toBeGreaterThan(0);
    }
    for (const kind of ['brute', 'boss'] as const) {
      const world = combat('long');
      state(world).towers.set(82, { kind: 'long', readyAt: 0, levels: NO_LEVELS, damageTotal: 0, damageWave: 0 });
      state(world).enemies = [enemy(100, 1, 0.5, kind)];
      const before = world.stats();
      world.step();
      expect(world.stats().lives - before.lives).toBe(livesOf(kind));
      expect(world.stats().waveTally.livesGained - before.waveTally.livesGained).toBe(livesOf(kind));
      expect(world.combatOutcomes).toMatchObject([{ kind: 'kill', enemy: 100, species: kind, lives: livesOf(kind) }]);
      expect(world.enemyViews()).toMatchObject([{ id: 100, hp: respawnHp(SPECIES[kind].hp, 1) }]);
    }
  });

  it('fires one blast centered on the tower and hits only enemies in range, once each', () => {
    const world = combat('short');
    const { damage, range } = TOWERS.short;
    const near = Object.assign(enemy(100, 1, damage / 2), placeAt(1 + reach(range) / 2));
    const opposite = Object.assign(enemy(101, 1), placeAt(1 - Math.min(1, reach(range)) / 2));
    const outside = Object.assign(enemy(102, 1), placeAt(1.5 + reach(range)));
    state(world).enemies = [near, opposite, outside];
    const before = world.stats();
    expect(world.step()).toEqual([{ cell: 81, kind: 'short', target: { x: 1, y: 1 } }]);
    expect(world.stats().damage - before.damage).toBe(damage / 2 + damage);
    expect(world.stats().killed - before.killed).toBe(1);
    expect(world.enemyViews()).toMatchObject([
      { id: 100, hp: respawnHp(SPECIES[PLAIN].hp, 1) },
      { id: 101, hp: SPECIES[PLAIN].hp - damage },
      { id: 102, hp: SPECIES[PLAIN].hp },
    ]);
    expect(world.step()).toEqual([]);
  });

  it('reports simultaneous escapes and kills separately, and stops before attacking on lethal escape', () => {
    // The exiting monster costs exactly the run's lives (defeat) or one less than them (survival).
    const cost = livesOf(PLAIN);
    for (const lives of [cost, cost + 1]) {
      const survives = lives > cost;
      const world = combat('long');
      state(world).lives = lives;
      state(world).enemies = [
        Object.assign(enemy(100, 79), { nextCheckpoint: 3, nextCell: 159, progress: 0.99 }),
        enemy(101, 1, 0.5),
      ];
      const before = world.stats(); world.step();
      expect(world.combatOutcomes.map(e => e.kind)).toEqual(survives ? ['exit', 'kill'] : ['exit']);
      expect(world.stats().damage - before.damage).toBe(survives ? 0.5 : 0);
      // The exit is applied first: a kill in the same tick cannot save a run at zero lives.
      expect(world.stats()).toMatchObject(survives
        ? { phase: 'wave', lives: lives - cost + livesOf(PLAIN), killed: before.killed + 1 }
        : { phase: 'defeat', lives: 0, killed: before.killed, livesGained: before.livesGained });
      expect(world.stats().gold).toBe(before.gold);
    }
  });

  it('respawns a killed monster in place, at a grown full health and unslowed, on the same course', () => {
    const world = combat('long');
    const target = Object.assign(enemy(100, 1, 1), { nextCell: 2, progress: 0.4, nextCheckpoint: 0, slowedUntil: 1000 });
    state(world).enemies = [target];
    world.step();
    const [respawned] = state(world).enemies;
    expect(respawned).toBe(target);
    expect(respawned).toMatchObject({ id: 100, hp: respawnHp(SPECIES[PLAIN].hp, 1), deaths: 1, cell: 1, nextCell: 2, nextCheckpoint: 0, slowedUntil: 0 });
    expect(world.enemyViews()[0].slowed).toBe(false);
    const { x, y } = world.enemyViews(1)[0];
    expect(world.combatOutcomes).toEqual([{ kind: 'kill', point: { x, y }, enemy: 100, species: PLAIN, lives: livesOf(PLAIN) }]);
    // It moves at base speed again.
    state(world).towers.clear(); world.step();
    expect(world.enemyViews()[0].x - x).toBeCloseTo(SPECIES[PLAIN].cellsPerSecond / SIMULATION.tickRate);
  });

  it('keeps a respawned monster out of reach for the rest of the tick, then targetable again', () => {
    const world = combat('long');
    state(world).towers.set(82, { kind: 'short', readyAt: 0, levels: NO_LEVELS, damageTotal: 0, damageWave: 0 });
    state(world).towers.set(83, { kind: 'long', readyAt: 0, levels: NO_LEVELS, damageTotal: 0, damageWave: 0 });
    state(world).enemies = [enemy(100, 2, 1)];
    const before = world.stats();
    expect(world.step().map(shot => shot.cell)).toEqual([81]);
    expect(world.stats().damage - before.damage).toBe(1);
    expect(world.stats().killed - before.killed).toBe(1);
    expect(world.enemyViews()[0].hp).toBe(respawnHp(SPECIES[PLAIN].hp, 1));
    // Only the first tower fired; the others hit it on the next tick.
    expect(state(world).towers.get(82)!.readyAt).toBe(0);
    expect(state(world).towers.get(83)!.readyAt).toBe(0);
    world.step();
    expect(world.enemyViews()[0].hp).toBe(respawnHp(SPECIES[PLAIN].hp, 1) - TOWERS.long.damage - TOWERS.short.damage);
  });

  it('counts only the damage left after armor, for the run and the tower', () => {
    // Armor worth half a shot, whatever the bestiary holds.
    const spec: MonsterSpec = { species: PLAIN, modifiers: [['armored', TOWERS.long.damage / 2]] };
    const { hp, armor } = monsterStats(spec);
    const world = combat('long');
    state(world).enemies = [createMonster(100, spec, 1, { x: 1, y: 0 })];
    const before = world.stats();
    const towerBefore = state(world).towers.get(81)!.damageWave;
    world.step();
    const dealt = TOWERS.long.damage - armor;
    expect(world.enemyViews()[0]).toMatchObject({ hp: hp - dealt, armor });
    expect(world.stats().damage - before.damage).toBe(dealt);
    expect(state(world).towers.get(81)!.damageWave - towerBefore).toBe(dealt);
  });

  it('shows in its view each modifier a monster carries, whatever the power', () => {
    const world = combat('long');
    const ids = Object.keys(MODIFIERS) as ModifierId[];
    const modifiers = ids.map(id => [id, MODIFIERS[id].power * 2] as const);
    state(world).enemies = [createMonster(100, { species: PLAIN, modifiers }, 1, { x: 1, y: 0 })];
    expect(world.enemyViews()[0].modifiers).toEqual(ids);
    state(world).enemies = [enemy(101, 1)];
    expect(world.enemyViews()[0].modifiers).toEqual([]);
  });

  it('multishot chooses distinct targets, as many as it shoots at once', () => {
    const { damage, range, targets } = TOWERS.dual;
    const world = combat('dual');
    // All in range, one too many.
    state(world).enemies = Array.from({ length: targets + 1 }, (_, i) =>
      Object.assign(enemy(100 + i, 1), placeAt(1 + reach(range) / 2 * i / targets)));
    const shots = world.step();
    expect(shots).toHaveLength(targets);
    expect(new Set(shots.map(shot => shot.target.x)).size).toBe(targets);
    const hp = SPECIES[PLAIN].hp;
    expect(world.enemyViews().map(e => e.hp)).toEqual([...Array(targets).fill(hp - damage), hp]);
  });

  it('freeze hits and slows every enemy around its target in one shot, and a kill clears the slow', () => {
    const world = combat('freeze');
    const { damage, splash } = TOWERS.freeze;
    const hp = SPECIES[PLAIN].hp;
    // Tower on cell 81, just below x = 1. The last enemy is in range, but outside the burst.
    const near = splash / 2, outside = splash + 0.1;
    state(world).enemies = [enemy(100, 1), enemy(101, 1), enemy(102, 1, damage), enemy(103, 1)];
    [0, near, near, outside].forEach((progress, i) => Object.assign(state(world).enemies[i], placeAt(1 + progress)));
    const shots = world.step();
    expect(shots).toHaveLength(1);
    expect(shots[0].target.x).toBeCloseTo(world.enemyViews()[0].x);
    const [first, second, killed, far] = world.enemyViews();
    for (const hit of [first, second]) expect(hit).toMatchObject({ hp: hp - damage, slowed: true });
    expect(killed).toMatchObject({ hp: killed.maxHp, slowed: false });
    expect(killed.maxHp).toBeGreaterThan(hp);
    expect(far).toMatchObject({ hp, slowed: false });
  });

  it('throws the snowball only at an enemy in range, and its burst reaches past that range', () => {
    const { range, splash, damage } = TOWERS.freeze;
    const hp = SPECIES[PLAIN].hp;
    // The tower stands one row below the enemies.
    const edge = 1 + reach(range);
    const world = combat('freeze');
    // First in spawn order, but out of range: it is not aimed at, only caught in the burst.
    state(world).enemies = [
      Object.assign(enemy(100, 1), placeAt(edge + splash / 2)),
      Object.assign(enemy(101, 1), placeAt(edge - splash / 4)),
    ];
    const [shot] = world.step();
    expect(shot.target.x).toBeCloseTo(world.enemyViews()[1].x);
    for (const view of world.enemyViews()) expect(view).toMatchObject({ hp: hp - damage, slowed: true });

    const idle = combat('freeze');
    state(idle).enemies = [Object.assign(enemy(100, 1), placeAt(edge + splash / 2))];
    expect(idle.step()).toEqual([]);
    expect(idle.enemyViews()[0]).toMatchObject({ hp, slowed: false });
    expect(state(idle).towers.get(81)!.readyAt).toBe(0);
  });

  it('refreshes a nonstacking slow, expires exactly, and does not alter spawns', () => {
    const world = combat('freeze');
    state(world).enemies = [enemy(100, 1, STURDY)];
    world.step();
    const base = SPECIES[PLAIN].cellsPerSecond / SIMULATION.tickRate;
    const slowed = base * (1 - TOWERS.freeze.slowFraction);
    let previous = world.enemyViews()[0].x;
    world.step();
    expect(world.enemyViews()[0].x - previous).toBeCloseTo(slowed, 9);
    state(world).towers.get(81)!.readyAt = 0;
    const oldExpiry = state(world).enemies[0].slowedUntil;
    world.step();
    // Counted again from this hit, two ticks after the first, rather than added to it.
    expect(state(world).enemies[0].slowedUntil).toBe(oldExpiry + 2);
    state(world).towers.clear();
    const expires = state(world).enemies[0].slowedUntil;
    for (let tick = world.ticks + 1; tick < expires; tick++) {
      previous = world.enemyViews()[0].x; world.step();
      expect(world.enemyViews()[0].x - previous).toBeCloseTo(slowed, 9);
    }
    previous = world.enemyViews()[0].x; world.step();
    expect(world.enemyViews()[0].slowed).toBe(false);
    expect(world.enemyViews()[0].x - previous).toBeCloseTo(base, 9);
    const { ticks } = world;
    expect(world.stats().waiting).toBe(waveSchedule(TEST_WAVES[0]).filter(spawn => spawn.tick >= ticks).length);
  });

  it('credits each tower its own useful damage, per wave and in total, kept on move and dropped on sale', () => {
    const world = new MazeWorld(map(), TEST_WAVES);
    // The scenario needs two towers and two survived waves.
    state(world).gold = 2 * ECONOMY.towerCost;
    state(world).lives = 10_000;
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
    expect(world.towerViews().map(({ cell, damageTotal }) => ({ cell, damageTotal })))
      .toEqual([{ cell: 81, damageTotal: first[0].damageTotal }, { cell: 85, damageTotal: first[1].damageTotal }]);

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
    const world = new MazeWorld(map(8), TEST_WAVES);
    world.dispatch({ type: 'start-wave' });
    const schedule = waveSchedule(TEST_WAVES[0]);
    const startLives = exitCost(TEST_WAVES.slice(0, 1)) + 1;
    state(world).lives = startLives;
    let exits = 0;
    let lost = 0;
    while (world.stats().phase === 'wave') {
      world.step();
      const out = world.combatOutcomes.filter(o => o.kind === 'exit');
      exits += out.length;
      // Monster ids follow spawn order, so each exit costs the lives of its scheduled kind.
      for (const o of out) expect(o.lives).toBe(monsterStats(schedule[o.enemy]).lives);
      lost += out.reduce((sum, o) => sum + o.lives, 0);
      if (out.length > 0) expect(world.stats().lives).toBe(startLives - lost);
    }
    expect(exits).toBe(schedule.length);
    expect(world.stats()).toMatchObject({ phase: 'preparation', active: 0, waiting: 0, finished: schedule.length });
  });

  it('balances each wave as kills minus monsters, with the wave reward once and none on defeat', () => {
    const world = new MazeWorld(map(), TEST_WAVES);
    const schedule = waveSchedule(TEST_WAVES[0]);
    const cost = exitCost(TEST_WAVES.slice(0, 1));
    // Enough lives to survive even if every monster exits once, and gold for the two towers.
    const startLives = cost + 1;
    state(world).lives = startLives;
    state(world).gold = 2 * ECONOMY.towerCost;
    expect(world.dispatch({ type: 'place', cell: 81, tower: 'long' })).toBe('ok');
    expect(world.dispatch({ type: 'place', cell: 85, tower: 'dual' })).toBe('ok');
    // The test defense must kill, whatever the balance.
    overpower(world, 81);
    const gold = world.stats().gold;
    world.dispatch({ type: 'start-wave' }); finish(world);
    const { waveTally, lives, livesGained, livesLost } = world.stats();
    expect(waveTally.kills).toBeGreaterThan(0);
    // Killed monsters respawn, so every monster still exits once and costs its lives.
    expect(waveTally.exits).toBe(schedule.length);
    expect(livesLost).toBe(cost);
    expect(livesGained).toBeGreaterThanOrEqual(waveTally.kills);
    expect(lives - startLives).toBe(livesGained - livesLost);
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
    const world = new MazeWorld(map(), TEST_WAVES);
    state(world).gold = 2 * ECONOMY.towerCost;
    world.dispatch({ type: 'place', cell: 81, tower: 'long' });
    world.dispatch({ type: 'place', cell: 85, tower: 'dual' });
    overpower(world, 81);
    world.dispatch({ type: 'start-wave' }); finish(world);
    expect(world.stats().livesGained).toBeGreaterThan(0);
    world.dispatch({ type: 'restart-waves' });
    expect(world.stats()).toMatchObject({ lives: GAME.startingLives, killed: 0, finished: 0, livesGained: 0, livesLost: 0,
      waveTally: { kills: 0, exits: 0, livesGained: 0, livesLost: 0 } });
  });
});

describe('schedule and determinism', () => {
  it('builds each schedule in tick order, interleaving groups and breaking ties by group order', () => {
    // The scheduler is tested on its own fixture; the real waves are only checked for well-formedness.
    const fixtureWave = { groups: [
      { species: 'standard', count: 2, startTick: 0, intervalTicks: 30 },
      { species: 'fast', count: 2, startTick: 10, intervalTicks: 30 },
      { species: 'heavy', count: 1, startTick: 30, intervalTicks: 1 },
    ] } as const;
    expect(waveSchedule(fixtureWave)).toEqual([
      { species: 'standard', tick: 0 }, { species: 'fast', tick: 10 },
      { species: 'standard', tick: 30 }, { species: 'heavy', tick: 30 }, { species: 'fast', tick: 40 },
    ]);
    expect(WAVES.length).toBeGreaterThan(0);
    for (const wave of WAVES) {
      const schedule = waveSchedule(wave);
      expect(schedule.length).toBe(wave.groups.reduce((sum, group) => sum + group.count, 0));
      expect(schedule.length).toBeGreaterThan(0);
      expect(schedule[0].tick).toBeGreaterThanOrEqual(0);
      schedule.slice(1).forEach((spawn, k) => expect(spawn.tick).toBeGreaterThanOrEqual(schedule[k].tick));
      for (const spawn of schedule) expect(SPECIES).toHaveProperty(spawn.species);
    }
  });

  it('releases each spawn exactly at its scheduled tick', () => {
    const world = new MazeWorld(map(8), TEST_WAVES); state(world).lives = exitCost(TEST_WAVES) + 1;
    for (const wave of TEST_WAVES) {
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
        for (let cell = 0; cell < world.map.width * world.map.height; cell++) {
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
