import { describe, expect, it } from 'vitest';
import { BLINK, CHARGE, LIMITS, MODIFIERS, SIMULATION, SPECIES, TOWERS } from '../src/game/config';
import type { ArchetypeId, MonsterSpec, SpeciesId, TowerKind, Wave } from '../src/game/config';
import { generateMap } from '../src/game/generation';
import { cellPoint } from '../src/game/grid';
import type { MazeMap } from '../src/game/grid';
import { monsterStats, respawnHp } from '../src/game/monster';
import type { Monster } from '../src/game/monster';
import { MazeWorld } from '../src/game/world';
import { stepUntil } from './helpers';

// Every scenario builds its own corridor and sends one monster of its own wave.
/** The least armored species of an archetype, so that towers hurt it. */
function speciesOf(archetype: ArchetypeId): SpeciesId {
  return (Object.keys(SPECIES) as SpeciesId[]).filter(species => SPECIES[species].archetype === archetype)
    .sort((a, b) => (SPECIES[a].armor ?? 0) - (SPECIES[b].armor ?? 0))[0];
}
const CHARGER = speciesOf('charger');
const BLINKER = speciesOf('blinker');
const WALKER = speciesOf('walker');
const COOLDOWN = Math.ceil(BLINK.cooldownSeconds * SIMULATION.tickRate);
const SLOWED = 1 - TOWERS.freeze.slowFraction;
/** Enough health to outlive every hit of a scenario. */
const STURDY = 1_000_000;

/** `S` spawn, `1`…`9` checkpoints, `E` exit, `#` rock. */
function fixture(...rows: string[]): MazeMap {
  const cells = rows.join('');
  return {
    width: rows[0].length, height: rows.length, seed: 'fixture',
    terrain: new Set(Array.from(cells.matchAll(/#/g), match => match.index)),
    spawn: cells.indexOf('S'),
    checkpoints: [...cells].filter(c => /\d/.test(c)).sort().map(c => cells.indexOf(c)),
    exit: cells.indexOf('E'),
  };
}

type Tower = { kind: TowerKind; readyAt: number; levels: { damage: number; speed: number }; damageTotal: number; damageWave: number };
type Internals = { tick: number; lives: number; enemies: Monster[]; towers: Map<number, Tower> };
function state(world: MazeWorld) { return world as unknown as Internals; }

/** A world one tick after its only monster appeared. */
function release(map: MazeMap, spec: MonsterSpec): { world: MazeWorld; monster: Monster } {
  const world = new MazeWorld(map, [{ groups: [{ ...spec, count: 1, startTick: 0, intervalTicks: 0 }] }]);
  state(world).lives = 1_000;
  world.dispatch({ type: 'start-wave' });
  world.step();
  return { world, monster: state(world).enemies[0] };
}

/** Adds a loaded tower on `cell`, which may even be on the route. */
function arm(world: MazeWorld, cell: number, kind: TowerKind = 'long') {
  state(world).towers.set(cell, { kind, readyAt: 0, levels: { damage: 0, speed: 0 }, damageTotal: 0, damageWave: 0 });
}

function put(monster: Monster, cell: number, progress = 0, nextCell?: number) {
  Object.assign(monster, { cell, progress, nextCell, hp: STURDY });
}

function here(world: MazeWorld) {
  const [{ x, y }] = world.enemyViews();
  return { x, y };
}

/** Speed on each cell of the way to the exit, in order. */
function speeds(map: MazeMap, spec: MonsterSpec): number[] {
  const { world, monster } = release(map, spec);
  const seen = [monster.cellsPerSecond];
  let cell = monster.cell;
  while (world.stats().phase === 'wave') {
    world.step();
    if (monster.cell !== cell && monster.nextCell !== undefined) seen.push(monster.cellsPerSecond);
    if (monster.nextCell !== undefined) cell = monster.cell;
  }
  return seen;
}

function ticksToExit(map: MazeMap, species: SpeciesId): number {
  const { world } = release(map, { species });
  let ticks = 1;
  for (; world.stats().phase === 'wave'; ticks++) world.step();
  return ticks;
}

describe('charger', () => {
  const START = SPECIES[CHARGER].cellsPerSecond;
  /** Speed after crossing `straight` cell centres without turning. */
  const curve = (straight: number) => Math.min(START + straight * CHARGE.speedPerCell, CHARGE.maxCellsPerSecond);
  const CELLS_TO_TOP = Math.ceil((CHARGE.maxCellsPerSecond - START) / CHARGE.speedPerCell);
  const corridor = fixture(`S${'.'.repeat(CELLS_TO_TOP + 10)}E`);

  it('gains speed on every straight cell up to its cap, from its starting speed', () => {
    const run = speeds(corridor, { species: CHARGER });
    expect(run).toEqual(run.map((_, cell) => curve(cell)));
    expect(run[0]).toBe(START);
    expect(run.at(-1)).toBe(CHARGE.maxCellsPerSecond);
  });

  it('applies the new speed from the cell centre itself, even in the middle of a tick', () => {
    const { world, monster } = release(corridor, { species: CHARGER });
    for (let tick = 2; monster.cell < CELLS_TO_TOP + 5; tick++) {
      world.step();
      let time = 0;
      for (let cell = 0; cell < monster.cell; cell++) time += 1 / curve(cell);
      time += monster.progress / curve(monster.cell);
      expect(time).toBeCloseTo(tick / SIMULATION.tickRate);
    }
  });

  it('restarts from its starting speed after a turn and after a half-turn', () => {
    expect(speeds(fixture('S..', '##.', '##E'), { species: CHARGER })).toEqual([0, 1, 0, 1].map(curve));
    // 1 is at the far end: the way to the exit goes back over the same cells.
    expect(speeds(fixture('SE.1'), { species: CHARGER })).toEqual([0, 1, 2, 0, 1].map(curve));
  });

  it('keeps its charge through a checkpoint crossed straight ahead', () => {
    expect(speeds(fixture('S.1.2E'), { species: CHARGER })).toEqual([0, 1, 2, 3, 4].map(curve));
  });

  it('is slower over several short straights than over one corridor of the same length, unlike a walker', () => {
    const straight = fixture('S.......E');
    const winding = fixture('S..##', '##.##', '##...', '####.', '####E');
    expect(new MazeWorld(winding).navigation.distance).toBe(new MazeWorld(straight).navigation.distance);
    expect(ticksToExit(winding, CHARGER)).toBeGreaterThan(ticksToExit(straight, CHARGER));
    expect(ticksToExit(winding, WALKER)).toBe(ticksToExit(straight, WALKER));
  });

  it('is slowed by the freeze without losing or doubling its gains, and gets its speed back', () => {
    const { world, monster } = release(corridor, { species: CHARGER });
    monster.slowedUntil = Infinity;
    for (let i = 0; i < 30_000 && monster.cell < CELLS_TO_TOP; i++) {
      const { cell, progress } = monster;
      world.step();
      expect(monster.cellsPerSecond).toBe(curve(monster.cell - (monster.nextCell === undefined ? 1 : 0)));
      if (monster.cell === cell) expect(monster.progress - progress).toBeCloseTo(curve(cell) * SLOWED / SIMULATION.tickRate);
    }
    expect(monster.cell).toBe(CELLS_TO_TOP);
    put(monster, CELLS_TO_TOP, 0.1, CELLS_TO_TOP + 1);
    world.step();
    expect(monster.progress).toBeCloseTo(0.1 + CHARGE.maxCellsPerSecond * SLOWED / SIMULATION.tickRate);
    monster.slowedUntil = 0;
    const { progress } = monster;
    world.step();
    expect(monster.progress - progress).toBeCloseTo(CHARGE.maxCellsPerSecond / SIMULATION.tickRate);
  });

  it('keeps its progress, direction and charge when it is killed between two cells', () => {
    const { world, monster } = release(corridor, { species: CHARGER });
    stepUntil(world, () => monster.cell >= 3 && monster.progress >= 0.3);
    const speed = monster.cellsPerSecond;
    monster.hp = 1;
    arm(world, 4);
    world.step();
    expect(world.combatOutcomes).toMatchObject([{ kind: 'kill' }]);
    state(world).towers.clear();
    expect(monster).toMatchObject({ deaths: 1, cell: 3, nextCell: 4, cellsPerSecond: speed });
    expect(monster.progress).toBeGreaterThan(0.3);
    stepUntil(world, () => monster.cell !== 3 && monster.nextCell !== undefined);
    expect(monster.cellsPerSecond).toBe(curve(4));
  });

  it('has its whole curve multiplied by a speed modifier, cap included', () => {
    const factor = MODIFIERS.swift.effect(MODIFIERS.swift.power).speedFactor!;
    const run = speeds(corridor, { species: CHARGER, modifiers: ['swift'] });
    run.forEach((speed, cell) => expect(speed).toBeCloseTo(curve(cell) * factor));
  });

  it('shows its momentum from none to full, and none again right after a turn', () => {
    const { world, monster } = release(fixture(`S${'.'.repeat(CELLS_TO_TOP + 2)}`, `${'#'.repeat(CELLS_TO_TOP + 2)}.`, `${'#'.repeat(CELLS_TO_TOP + 2)}E`), { species: CHARGER });
    const ability = () => world.enemyViews()[0].ability;
    expect(ability()).toEqual({ kind: 'charge', momentum: 0, heading: { x: 1, y: 0 } });
    stepUntil(world, () => monster.cell >= CELLS_TO_TOP + 1);
    expect(ability()).toMatchObject({ momentum: 1 });
    stepUntil(world, () => monster.cell >= CELLS_TO_TOP + 2 && monster.nextCell !== undefined);
    expect(ability()).toEqual({ kind: 'charge', momentum: 0, heading: { x: 0, y: 1 } });
  });
});

describe('blinker', () => {
  // Long enough to wait two cooldowns out at a walk, jumps included.
  const LENGTH = Math.max(60, Math.ceil(2 * BLINK.cooldownSeconds * SPECIES[BLINKER].cellsPerSecond) + 3 * BLINK.cells + 10);
  const corridor = fixture(`S${'.'.repeat(LENGTH)}E`, '.'.repeat(LENGTH + 2));
  const ROW = corridor.width;
  const WALK = SPECIES[BLINKER].cellsPerSecond / SIMULATION.tickRate;
  const ready = (world: MazeWorld) => (world.enemyViews()[0].ability as { ready: boolean }).ready;

  /** A sturdy blinker at an exact place, hit on the tick just played: it jumps on the next one. */
  function hit(map: MazeMap, cell: number, progress = 0, nextCell?: number, kind: TowerKind = 'long') {
    const { world, monster } = release(map, { species: BLINKER });
    // Placed one tick of walking back, so that the hit lands exactly there.
    put(monster, cell, progress - WALK, nextCell);
    arm(world, cell, kind);
    world.step();
    state(world).towers.clear();
    expect(monster.hp).toBeLessThan(STURDY);
    return { world, monster };
  }

  it('jumps once on the tick after several towers hit it, instead of walking', () => {
    const { world, monster } = release(corridor, { species: BLINKER });
    monster.hp = STURDY;
    for (const [cell, kind] of [[ROW, 'freeze'], [ROW + 1, 'dual'], [ROW + 2, 'long']] as const) arm(world, cell, kind);
    expect(ready(world)).toBe(true);
    const before = here(world).x + WALK;
    expect(world.step()).toHaveLength(3);
    expect(here(world).x).toBeCloseTo(before);
    expect(world.combatJumps).toEqual([]);
    expect(ready(world)).toBe(false);

    state(world).towers.clear();
    world.step();
    expect(world.combatJumps).toHaveLength(1);
    // The freeze shortens the walk, not the jump, and outlasts it.
    expect(here(world).x).toBeCloseTo(before + BLINK.cells);
    expect(world.enemyViews()[0].slowed).toBe(true);
    world.step();
    expect(world.combatJumps).toEqual([]);
    expect(here(world).x).toBeCloseTo(before + BLINK.cells + WALK * SLOWED);
  });

  it('can be triggered by every tower that hurts', () => {
    for (const kind of (Object.keys(TOWERS) as TowerKind[]).filter(id => TOWERS[id].damage > 0)) {
      const { world } = hit(corridor, 5, 0.5, 6, kind);
      world.step();
      expect(world.combatJumps).toHaveLength(1);
    }
  });

  it('is aimed at where it lands on the very tick of the jump', () => {
    const { world, monster } = hit(corridor, 5, 0.5, 6);
    const landing = 5 + BLINK.cells;
    // In range of the landing point only.
    arm(world, ROW + landing + 1, 'short');
    const { hp } = monster;
    expect(world.step()).toHaveLength(1);
    expect(monster.hp).toBeLessThan(hp);
  });

  it('stays put and keeps its jump when the last hit of the tick kills it', () => {
    const { world, monster } = release(corridor, { species: BLINKER });
    arm(world, ROW);
    arm(world, ROW + 1);
    monster.hp = TOWERS.long.damage + 1;
    world.step();
    expect(world.combatOutcomes).toMatchObject([{ kind: 'kill' }]);
    expect(ready(world)).toBe(true);
    const { x } = here(world);
    state(world).towers.clear();
    world.step();
    expect(world.combatJumps).toEqual([]);
    expect(here(world).x).toBeCloseTo(x + WALK);
  });

  it('needs a wound: a hit absorbed by armor slows it but triggers nothing', () => {
    const { world, monster } = release(corridor, { species: BLINKER, modifiers: [['armored', TOWERS.freeze.damage]] });
    arm(world, ROW, 'freeze');
    world.step();
    expect(monster.hp).toBe(monster.maxHp);
    expect(world.enemyViews()[0].slowed).toBe(true);
    expect(ready(world)).toBe(true);
    world.step();
    expect(world.combatJumps).toEqual([]);
  });

  it('recharges for exactly the cooldown from the triggering hit, ignoring the hits in between', () => {
    const { world, monster } = release(corridor, { species: BLINKER });
    for (let x = 0; x < ROW; x++) arm(world, ROW + x);
    const jumps: number[] = [];
    const first = state(world).tick + 1;
    for (let i = 0; i < 2 * COOLDOWN + 2; i++) {
      monster.hp = STURDY;
      for (const tower of state(world).towers.values()) tower.readyAt = 0;
      world.step();
      expect(monster.hp).toBeLessThan(STURDY);
      if (world.combatJumps.length > 0) jumps.push(state(world).tick);
    }
    // A hit on tick 99 jumps on 100; the next hit that counts is on 99 + cooldown.
    expect(jumps).toEqual([first + 1, first + COOLDOWN + 1, first + 2 * COOLDOWN + 1]);
  });

  it('does not recharge faster when it is slowed or killed, nor remember a hit taken meanwhile', () => {
    const { world, monster } = hit(corridor, 2, 0.5, 3);
    const trigger = state(world).tick;
    monster.slowedUntil = Infinity;
    world.step();
    // Killed while recharging, then wounded one tick before it is ready.
    monster.hp = 1;
    arm(world, ROW + monster.cell);
    world.step();
    expect(monster.deaths).toBe(1);
    expect(monster.maxHp).toBe(respawnHp(monsterStats({ species: BLINKER }).hp, 1));
    state(world).towers.clear();
    expect(ready(world)).toBe(false);
    stepUntil(world, () => world.ticks >= trigger + COOLDOWN - 2);
    monster.hp = STURDY;
    arm(world, ROW + monster.cell);
    world.step();
    expect(monster.hp).toBeLessThan(STURDY);
    state(world).towers.clear();
    expect(ready(world)).toBe(true);
    for (let i = 0; i < 5; i++) {
      world.step();
      expect(world.combatJumps).toEqual([]);
    }
  });

  it('measures the jump along the route, from between two cells and around a bend', () => {
    const bend = fixture(`S..${'#'.repeat(BLINK.cells)}`, `##.${'#'.repeat(BLINK.cells)}`, `##${'.'.repeat(BLINK.cells)}E`);
    const { world } = hit(bend, 0, 0.5, 1);
    world.step();
    // The jump is followed cell by cell from (0.5, 0) around the corner at (2, 0).
    const route = [{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 1 }, ...Array.from({ length: BLINK.cells }, (_, i) => ({ x: 2 + i, y: 2 }))];
    const { path } = world.combatJumps[0];
    expect(path[0].x).toBeCloseTo(0.5);
    expect(path.slice(1, -1)).toEqual(route.slice(0, BLINK.cells));
    const length = path.slice(1).reduce((sum, p, i) => sum + Math.abs(p.x - path[i].x) + Math.abs(p.y - path[i].y), 0);
    expect(length).toBeCloseTo(BLINK.cells);
    const landed = here(world);
    expect(path.at(-1)).toEqual(landed);
    // It appears there at once: no frame shows it in between.
    for (const alpha of [0, 0.5, 1]) expect(world.enemyViews(alpha)[0]).toMatchObject(landed);
  });

  it('stops at the next checkpoint, validates it once and loses the rest of the jump', () => {
    const map = fixture(`S....1.2.......E`);
    const [first, second] = map.checkpoints;
    // Half a cell away: any jump would go past it.
    const { world, monster } = hit(map, first - 1, 0.5, first);
    world.step();
    expect(here(world)).toEqual(cellPoint(map, first));
    expect(monster.nextCheckpoint).toBe(1);
    expect(ready(world)).toBe(false);
    // A tower covering the checkpoint hits it there without a second jump.
    arm(world, first);
    world.step();
    expect(monster.hp).toBeLessThan(STURDY);
    state(world).towers.clear();
    world.step();
    expect(world.combatJumps).toEqual([]);
    expect(monster.nextCheckpoint).toBe(1);
    stepUntil(world, () => monster.cell === second);
    expect(monster.nextCheckpoint).toBe(2);
  });

  it('passes over a checkpoint out of sequence and an exit met too early', () => {
    const map = fixture(`S2E${'.'.repeat(BLINK.cells + 2)}1`);
    const { world, monster } = hit(map, 0, 0.5, 1);
    world.step();
    expect(here(world).x).toBeCloseTo(0.5 + BLINK.cells);
    expect(monster.nextCheckpoint).toBe(0);
    expect(world.stats().finished).toBe(0);
  });

  it('can jump into the exit, which costs its lives once, before any tower fires', () => {
    const map = fixture('S1.......E');
    const cost = monsterStats({ species: BLINKER }).lives;
    for (const lives of [cost, cost + 5]) {
      const { world, monster } = hit(map, map.exit - 1, 0.5, map.exit);
      monster.nextCheckpoint = 1;
      state(world).lives = lives;
      arm(world, map.exit);
      expect(world.step()).toEqual([]);
      expect(world.combatOutcomes).toMatchObject([{ kind: 'exit', point: cellPoint(map, map.exit), lives: cost }]);
      expect(world.combatJumps[0].path.at(-1)).toEqual(cellPoint(map, map.exit));
      expect(world.enemyViews()).toEqual([]);
      // At zero lives the defeat wins over the end of the wave.
      expect(world.stats()).toMatchObject({ lives: lives - cost, finished: 1, livesLost: cost, phase: lives > cost ? 'victory' : 'defeat' });
      world.step();
      expect(world.combatJumps).toEqual([]);
    }
  });
});

describe('determinism with both archetypes', () => {
  const WAVES: readonly Wave[] = [{ groups: [
    { species: [CHARGER, BLINKER], count: 8, startTick: 0, intervalTicks: 20 },
    { species: BLINKER, modifiers: ['elite', 'swift'], count: 2, startTick: 10, intervalTicks: 50 },
  ] }];

  function setUp(): MazeWorld {
    const world = new MazeWorld(generateMap('LIME-019'), WAVES);
    prepare(world);
    return world;
  }
  function prepare(world: MazeWorld) {
    Object.assign(state(world), { lives: 1_000, gold: 1_000 });
    const route = world.navigation.routes.flat();
    (['long', 'dual', 'freeze', 'short'] as const).slice(0, LIMITS.towers).forEach((tower, i) => {
      const near = route.slice(5 + i * 8).flatMap(cell => [cell + 1, cell - 1, cell + world.map.width]);
      const site = near.find(cell => !route.includes(cell) && world.preview('place', cell, tower) === 'ok')!;
      expect(world.dispatch({ type: 'place', cell: site, tower })).toBe('ok');
    });
    world.dispatch({ type: 'start-wave' });
  }

  /** Plays the wave in frames of `speed` ticks; the trace holds everything a step can change. */
  function play(world: MazeWorld, speed: number, pauses = false) {
    const trace: unknown[] = [];
    while (world.stats().phase === 'wave') {
      for (let i = 0; i < speed && world.stats().phase === 'wave'; i++) {
        const shots = world.step();
        trace.push({ shots, jumps: world.combatJumps, outcomes: world.combatOutcomes, enemies: world.enemyViews(), stats: world.stats() });
      }
      // A pause only redraws the same tick.
      if (pauses) for (const alpha of [0.2, 0.8]) world.enemyViews(alpha);
    }
    return trace;
  }

  it('replays the same positions, capacities, damage and lives at every speed and with pauses', () => {
    const reference = play(setUp(), 1);
    const jumps = (reference as { jumps: unknown[] }[]).flatMap(step => step.jumps);
    expect(jumps.length).toBeGreaterThan(0);
    for (const speed of [2, 5, 10]) expect(play(setUp(), speed, true)).toEqual(reference);
  });

  it('carries no charge, jump or cooldown over to the next attempt', () => {
    const reference = play(setUp(), 1);
    const world = setUp();
    // Restart between a hit and its jump, then on the tick of the jump itself.
    for (const extra of [0, 1]) {
      const waiting = () => state(world).enemies.some(m => m.ability(state(world).tick)?.kind === 'blink' && !(m.ability(state(world).tick) as { ready: boolean }).ready);
      stepUntil(world, waiting);
      for (let i = 0; i < extra; i++) world.step();
      expect(world.combatJumps.length > 0).toBe(extra > 0);
      world.dispatch({ type: 'restart-waves' });
      expect(world.combatJumps).toEqual([]);
      prepare(world);
    }
    expect(play(world, 1)).toEqual(reference);
  });
});
