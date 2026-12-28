import { describe, expect, it, vi } from 'vitest';
import { SHOP, SPECIES } from '../src/game/config';
import type { ShopItem, SpeciesId, Wave } from '../src/game/config';
import type { MazeMap } from '../src/game/grid';
import type { Monster } from '../src/game/monster';
import { replayRun, saveRun } from '../src/game/save';
import type { SavedRun } from '../src/game/save';
import { MazeWorld } from '../src/game/world';
import type { MazeCommand } from '../src/game/world';

// Resuming plays the run again from its real start: unlike elsewhere, funding a world by hand would be cheating.
vi.mock('../src/game/config', async (importOriginal) => {
  const config = await importOriginal<typeof import('../src/game/config')>();
  return {
    ...config,
    GAME: { ...config.GAME, startingLives: 100_000 },
    ECONOMY: { ...config.ECONOMY, startingGold: 100_000 },
  };
});

// Three rows: the route runs along row 0, rows 1 and 2 are free to build on.
const WIDTH = 20;
const at = (x: number, y: number) => y * WIDTH + x;
const ROCK = at(10, 2);
const MAP: MazeMap = { width: WIDTH, height: 3, seed: 'test', terrain: new Set([ROCK]),
  spawn: 0, checkpoints: [WIDTH - 3, WIDTH - 2, WIDTH - 1], exit: at(WIDTH - 1, 1) };

// Every species, so that every state a monster can carry has to come back.
const species = Object.keys(SPECIES) as SpeciesId[];
const wave = (count: number): Wave => ({ groups: [{ species, count, startTick: 0, intervalTicks: 15 }] });
const WAVES = [wave(species.length), wave(species.length)];

const TOWER = at(4, 1);
const BUILD: MazeCommand[] = [
  { type: 'place', cell: TOWER, tower: 'dual' },
  { type: 'place', cell: at(6, 1), tower: 'long' },
  { type: 'place', cell: at(8, 1), tower: 'freeze' },
  { type: 'place', cell: at(2, 0) },
  { type: 'upgrade', cell: TOWER, track: 'damage' },
  { type: 'move', from: at(6, 1), to: at(7, 2) },
  { type: 'break-rock', cell: ROCK },
  ...(Object.keys(SHOP) as ShopItem[]).map((item): MazeCommand => ({ type: 'buy', item })),
  { type: 'undo' },
  { type: 'remove', cell: at(2, 0) },
];

type Internals = { gold: number; enemies: Monster[]; towers: Map<number, { readyAt: number }> };
function state(world: MazeWorld) { return world as unknown as Internals; }

/** Everything a player or the simulation can tell apart, down to the monsters on the map. */
function picture(world: MazeWorld) {
  return {
    stats: world.stats(),
    ticks: world.ticks,
    commands: world.commands,
    canUndo: world.canUndo,
    terrain: [...world.map.terrain],
    obstacles: [...world.obstacles],
    navigation: world.navigation,
    towers: world.towerViews(),
    readyAt: [...state(world).towers.values()].map(tower => tower.readyAt),
    enemies: state(world).enemies,
  };
}

function accept(world: MazeWorld, ...commands: MazeCommand[]) {
  for (const command of commands) expect([command, world.dispatch(command)]).toEqual([command, expect.toBeOneOf(['ok', true])]);
}

/** Steps up to `ticks` times, or to the end of the wave, and returns what happened on each. */
function play(world: MazeWorld, ticks = 30_000) {
  const log: unknown[] = [];
  for (let i = 0; i < ticks && world.stats().phase === 'wave'; i++) log.push([world.step(), world.combatOutcomes, world.combatJumps]);
  return log;
}

/** What the browser gives back: the save as text, read again. */
function stored(world: MazeWorld): SavedRun {
  return JSON.parse(JSON.stringify(saveRun(world)));
}

/** Plays a saved run again in one go, and notes the share played at each yield. */
function resumeRun(map: MazeMap, run: SavedRun, waves: readonly Wave[], shares: number[] = []): MazeWorld | undefined {
  const replay = replayRun(map, run, waves);
  for (;;) {
    const step = replay.next();
    if (step.done) return step.value;
    shares.push(step.value);
  }
}

function resumed(world: MazeWorld): MazeWorld {
  const again = resumeRun(MAP, stored(world), WAVES);
  expect(again).toBeDefined();
  return again!;
}

/** A run saved between two waves. */
function betweenWaves(): MazeWorld {
  const world = new MazeWorld(MAP, WAVES);
  accept(world, ...BUILD, { type: 'start-wave' });
  play(world);
  accept(world, { type: 'upgrade', cell: TOWER, track: 'speed' });
  return world;
}

describe('saved run', () => {
  it('comes back exactly as it stood, whenever it was saved', () => {
    const world = new MazeWorld(MAP, WAVES);
    const phases = new Set<string>();
    const check = () => {
      phases.add(world.stats().phase);
      expect(picture(resumed(world))).toEqual(picture(world));
    };
    check();
    for (const command of BUILD) {
      accept(world, command);
      check();
    }
    for (let i = 0; i < WAVES.length; i++) {
      accept(world, { type: 'start-wave' });
      check();
      play(world, 50);
      expect(world.stats().active).toBeGreaterThan(0);
      check();
      accept(world, { type: 'upgrade', cell: TOWER, track: 'speed' });
      play(world, 33);
      check();
      play(world);
      check();
    }
    accept(world, { type: 'next-tier' }, { type: 'place', cell: at(12, 1), tower: 'short' });
    expect(world.stats().tier).toBe(2);
    check();
    expect(phases).toEqual(new Set(['preparation', 'wave', 'victory']));
  });

  it('goes on like the original', () => {
    const world = betweenWaves();
    accept(world, { type: 'start-wave' });
    play(world, 60);
    const again = resumed(world);
    for (const run of [world, again]) accept(run, { type: 'upgrade', cell: TOWER, track: 'damage' });
    expect(play(again)).toEqual(play(world));
    expect(picture(again)).toEqual(picture(world));
  });

  it('tells how far it has been played again, all along', () => {
    const world = betweenWaves();
    while (world.stats().tier < 4) {
      accept(world, { type: world.stats().phase === 'victory' ? 'next-tier' : 'start-wave' });
      play(world);
    }
    const shares: number[] = [];
    expect(resumeRun(MAP, stored(world), WAVES, shares)).toBeDefined();
    // Always forward, from the start to the end, and never long without a word: even a slow phone
    // plays a thousand ticks within a frame, so the page can stay alive.
    const LONGEST = 1000;
    expect(world.ticks).toBeGreaterThan(2 * LONGEST);
    const steps = [...shares, 1].map((share, i) => share - (shares[i - 1] ?? 0));
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...steps) * world.ticks).toBeLessThanOrEqual(LONGEST);
  });

  it('only holds the accepted commands of the run under way', () => {
    const world = new MazeWorld(MAP, WAVES);
    expect(world.dispatch({ type: 'place', cell: ROCK })).toBe('terrain');
    expect(world.dispatch({ type: 'next-tier' })).toBe(false);
    expect(world.commands).toEqual([]);
    accept(world, BUILD[0]);
    const save = saveRun(world);
    accept(world, BUILD[1]);
    expect(save.commands).toEqual([{ tick: 0, command: BUILD[0] }]);
    world.dispatch({ type: 'restart-waves' });
    expect(world.commands).toEqual([]);
  });
});

describe('cheating with a save', () => {
  it('gains nothing from editing its figures', () => {
    const run = stored(betweenWaves());
    expect(resumeRun(MAP, run, WAVES)).toBeDefined();
    const { tier, wave, lives, gold } = run.progress;
    for (const edit of [{ tier: tier + 8 }, { wave: wave + 1 }, { lives: lives + 1 }, { gold: gold + 1 }, { phase: 'victory' as const }]) {
      expect(resumeRun(MAP, { ...run, progress: { ...run.progress, ...edit } }, WAVES)).toBeUndefined();
    }
  });

  it('cannot skip a wave or a palier', () => {
    const run = stored(new MazeWorld(MAP, WAVES));
    const send = (...commands: MazeCommand[]) => resumeRun(MAP, { ...run, commands: commands.map(command => ({ tick: 0, command })) }, WAVES);
    expect(send()).toBeDefined();
    expect(send({ type: 'next-tier' })).toBeUndefined();
    expect(send({ type: 'start-wave' }, { type: 'start-wave' })).toBeUndefined();
  });

  it('does not keep gold injected into the running game, nor what it bought', () => {
    const [cheated, honest] = [betweenWaves(), betweenWaves()];
    state(cheated).gold = Number.MAX_SAFE_INTEGER;
    expect(resumeRun(MAP, stored(cheated), WAVES)).toBeUndefined();
    const upgrade: MazeCommand = { type: 'upgrade', cell: TOWER, track: 'damage' };
    while (honest.dispatch(upgrade) === 'ok') accept(cheated, upgrade);
    expect(resumeRun(MAP, stored(honest), WAVES)).toBeDefined();
    // One upgrade more than the honest purse allows: refused, even with honest figures.
    accept(cheated, upgrade);
    expect(resumeRun(MAP, { ...stored(cheated), progress: stored(honest).progress }, WAVES)).toBeUndefined();
  });

  it('is refused rather than resumed differently once the rules have changed', () => {
    const run = stored(betweenWaves());
    expect(resumeRun(MAP, run, [wave(species.length * 2), WAVES[1]])).toBeUndefined();
  });

  it('survives anything a hand can write', () => {
    const run = stored(betweenWaves());
    const forged = (command: unknown) => ({ ...run, commands: [...run.commands, { tick: run.ticks, command }] });
    const broken: unknown[] = [
      {}, { ...run, progress: undefined }, { ...run, commands: undefined }, { ...run, commands: 'place' }, { ...run, commands: [null] },
      { ...run, commands: run.commands.map(({ command }) => ({ command })) },
      { ...run, commands: [...run.commands].reverse() },
      { ...run, ticks: undefined }, { ...run, ticks: String(run.ticks) }, { ...run, ticks: -1 }, { ...run, ticks: run.ticks + 1 }, { ...run, ticks: 1e15 },
      forged(null), forged({}), forged({ type: 'place', cell: 0.5 }), forged({ type: 'place', cell: -1 }),
      // Names every object inherits: their price is not a number.
      forged({ type: 'buy', item: 'constructor' }), forged({ type: 'upgrade', cell: TOWER, track: 'constructor' }),
    ];
    for (const save of broken) expect([save, resumeRun(MAP, save as SavedRun, WAVES)]).toEqual([save, undefined]);
  });
});
