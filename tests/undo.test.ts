import { describe, expect, it } from 'vitest';
import { ECONOMY, SHOP, SPECIES, TOWER_REFUND, upgradeCost } from '../src/game/config';
import type { ShopItem, SpeciesId, Wave } from '../src/game/config';
import type { MazeMap } from '../src/game/grid';
import { MazeWorld } from '../src/game/world';
import type { MazeCommand } from '../src/game/world';

// Three rows: the route runs along row 0, rows 1 and 2 are free to build on.
const WIDTH = 20;
const at = (x: number, y: number) => y * WIDTH + x;
const ROCK = at(10, 2);
function map(): MazeMap {
  return { width: WIDTH, height: 3, seed: 'test', terrain: new Set([ROCK]),
    spawn: 0, checkpoints: [WIDTH - 3, WIDTH - 2, WIDTH - 1], exit: at(WIDTH - 1, 1) };
}

const PLAIN = (Object.keys(SPECIES) as SpeciesId[])
  .find(id => SPECIES[id].archetype === 'walker' && (SPECIES[id].armor ?? 0) === 0)!;
const WAVE: Wave = { groups: [{ species: PLAIN, count: 3, startTick: 0, intervalTicks: 20 }] };

type Internals = { gold: number; lives: number; towers: Map<number, { readyAt: number }> };
function state(world: MazeWorld) { return world as unknown as Internals; }

function rich(waves: readonly Wave[] = [WAVE, WAVE]): MazeWorld {
  const world = new MazeWorld(map(), waves);
  state(world).gold = 100_000;
  state(world).lives = 100_000;
  return world;
}

/** Everything a player or the simulation can tell apart, towers in firing order. */
function picture(world: MazeWorld) {
  return {
    stats: world.stats(),
    terrain: [...world.map.terrain],
    obstacles: [...world.obstacles],
    navigation: structuredClone(world.navigation),
    towers: world.towerViews(),
    readyAt: [...state(world).towers.values()].map(tower => tower.readyAt),
  };
}

function accept(world: MazeWorld, ...commands: MazeCommand[]) {
  for (const command of commands) expect([command, world.dispatch(command)]).toEqual([command, 'ok']);
}

/** Plays the next wave to its end and returns every shot and outcome, tick by tick. */
function play(world: MazeWorld) {
  expect(world.dispatch({ type: 'start-wave' })).toBe(true);
  const log: unknown[] = [];
  for (let i = 0; i < 30000 && world.stats().phase === 'wave'; i++) log.push([world.step(), world.combatOutcomes]);
  expect(world.stats().phase).not.toBe('wave');
  return log;
}

const TOWER_A = at(4, 1);
const TOWER_B = at(6, 1);
const BUILD: MazeCommand[] = [
  { type: 'place', cell: TOWER_A, tower: 'dual' },
  { type: 'place', cell: TOWER_B, tower: 'long' },
  { type: 'upgrade', cell: TOWER_A, track: 'damage' },
];
/** One of each edit, on top of BUILD. */
const EDITS: MazeCommand[] = [
  { type: 'place', cell: at(2, 0) },
  { type: 'place', cell: at(8, 1), tower: 'freeze' },
  { type: 'upgrade', cell: TOWER_A, track: 'damage' },
  { type: 'upgrade', cell: TOWER_B, track: 'speed' },
  { type: 'move', from: TOWER_A, to: at(5, 2) },
  { type: 'move', from: at(2, 0), to: at(3, 0) },
  { type: 'break-rock', cell: ROCK },
  ...(Object.keys(SHOP) as ShopItem[]).map((item): MazeCommand => ({ type: 'buy', item })),
  { type: 'remove', cell: TOWER_B },
  { type: 'remove', cell: at(3, 0) },
];

describe('undo', () => {
  it('takes back every kind of edit, one at a time, down to the start of the preparation', () => {
    const world = rich();
    accept(world, ...BUILD);
    play(world);
    // Towers now carry damage and cooldowns, which must come back too.
    expect(world.towerViews().some(tower => tower.damageTotal > 0)).toBe(true);
    expect(world.canUndo).toBe(false);

    const pictures = [];
    for (const edit of EDITS) {
      pictures.push(picture(world));
      accept(world, edit);
    }
    for (const before of pictures.reverse()) {
      expect(world.canUndo).toBe(true);
      const revision = world.revision;
      expect(world.dispatch({ type: 'undo' })).toBe(true);
      expect(picture(world)).toEqual(before);
      expect(world.revision).toBeGreaterThan(revision);
    }
    expect(world.canUndo).toBe(false);
    const revision = world.revision;
    expect(world.dispatch({ type: 'undo' })).toBe(false);
    expect(world.revision).toBe(revision);
  });

  it('leaves the next wave exactly as if the edits had never been made', () => {
    const [edited, untouched] = [rich(), rich()];
    for (const world of [edited, untouched]) {
      accept(world, ...BUILD);
      play(world);
    }
    accept(edited, ...EDITS);
    while (edited.dispatch({ type: 'undo' }));
    expect(play(edited)).toEqual(play(untouched));
    expect(picture(edited)).toEqual(picture(untouched));
  });

  it('gives a sold tower its levels back and takes the refund', () => {
    const world = rich();
    accept(world, ...BUILD);
    const { gold } = world.stats();
    accept(world, { type: 'remove', cell: TOWER_A });
    expect(world.stats().gold).toBe(gold + TOWER_REFUND);
    world.dispatch({ type: 'undo' });
    expect(world.structureAt(TOWER_A)).toMatchObject({ type: 'tower', kind: 'dual', levels: { damage: 1, speed: 0 } });
    expect(world.stats()).toMatchObject({ gold, goldRefunded: 0, goldSpent: 2 * ECONOMY.towerCost + upgradeCost(0) });
  });

  it('ignores refused edits', () => {
    const world = rich();
    expect(world.dispatch({ type: 'place', cell: ROCK })).toBe('terrain');
    expect(world.dispatch({ type: 'upgrade', cell: TOWER_A, track: 'damage' })).toBe('no-tower');
    expect(world.canUndo).toBe(false);
  });

  it('can edit again after an undo', () => {
    const world = rich();
    accept(world, { type: 'place', cell: TOWER_A });
    world.dispatch({ type: 'undo' });
    const start = picture(world);
    accept(world, { type: 'place', cell: TOWER_B }, { type: 'place', cell: TOWER_A, tower: 'long' });
    world.dispatch({ type: 'undo' });
    expect([...world.obstacles]).toEqual([TOWER_B]);
    world.dispatch({ type: 'undo' });
    expect(picture(world)).toEqual(start);
  });

  it('stops at the launch of a wave, upgrades bought during it included', () => {
    const world = rich();
    accept(world, ...BUILD);
    expect(world.dispatch({ type: 'start-wave' })).toBe(true);
    expect(world.dispatch({ type: 'undo' })).toBe(false);
    accept(world, { type: 'upgrade', cell: TOWER_B, track: 'speed' });
    expect(world.dispatch({ type: 'undo' })).toBe(false);
    for (let i = 0; i < 30000 && world.stats().phase === 'wave'; i++) world.step();
    expect(world.stats().phase).toBe('preparation');
    expect(world.dispatch({ type: 'undo' })).toBe(false);
    expect(world.structureAt(TOWER_B)).toMatchObject({ levels: { speed: 1 } });
  });

  it('starts over with a new palier or a restarted run', () => {
    const world = rich([WAVE]);
    accept(world, ...BUILD);
    play(world);
    expect(world.stats().phase).toBe('victory');
    expect(world.dispatch({ type: 'undo' })).toBe(false);
    expect(world.dispatch({ type: 'next-tier' })).toBe(true);
    expect(world.dispatch({ type: 'undo' })).toBe(false);

    accept(world, { type: 'place', cell: at(8, 1) });
    world.dispatch({ type: 'restart-waves' });
    expect(world.dispatch({ type: 'undo' })).toBe(false);
    expect(world.obstacles.size).toBe(0);
  });
});
