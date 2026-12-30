import { describe, expect, it } from 'vitest';
import { BLINK, ECONOMY, GAME, LIMITS, SHOP, SIMULATION, SPECIES, TOWERS } from '../src/game/config';
import type { SpeciesId, Wave } from '../src/game/config';
import { fastForward } from '../src/game/fastForward';
import { generateMap } from '../src/game/generation';
import type { MazeMap } from '../src/game/grid';
import { respawnHp } from '../src/game/monster';
import type { Monster } from '../src/game/monster';
import { MazeWorld } from '../src/game/world';
import { PLAIN, stepUntil } from './helpers';

// Three rows: the route runs along row 0, rows 1 and 2 are free to build on, with room for every
// wall a palier lets a run own.
const WIDTH = Math.max(60, 10 + 2 * (LIMITS.walls + SHOP.wallPack.stock * SHOP.wallPack.walls));
function map(terrain: readonly number[] = []): MazeMap {
  return { width: WIDTH, height: 3, seed: 'test', terrain: new Set(terrain),
    spawn: 0, checkpoints: [WIDTH - 3, WIDTH - 2, WIDTH - 1], exit: WIDTH * 2 - 1 };
}
const at = (x: number, y: number) => y * WIDTH + x;

const species = Object.keys(SPECIES) as SpeciesId[];
const ARMORED = species.find(id => (SPECIES[id].armor ?? 0) > 0)!;
const BLINKER = species.find(id => SPECIES[id].archetype === 'blinker')!;

/** One monster per wave, so every test follows it on its own. */
function lone(id: SpeciesId): readonly Wave[] {
  const wave: Wave = { groups: [{ species: id, count: 1, startTick: 0, intervalTicks: 0 }] };
  return [wave, wave, wave];
}

type Internals = {
  gold: number; lives: number; enemies: Monster[];
  towers: Map<number, { readyAt: number }>;
};
function state(world: MazeWorld) { return world as unknown as Internals; }

/** Walls in staggered pairs, so the route snakes between rows 0 and 2. */
function zigzag(world: MazeWorld, walls = world.wallLimit) {
  state(world).gold += walls * ECONOMY.wallCost;
  for (let i = 0; i < walls; i++) {
    const pair = Math.floor(i / 2);
    const row = (pair % 2) + (i % 2);
    expect(world.dispatch({ type: 'place', cell: at(2 + pair * 3, row) })).toBe('ok');
  }
}

function buy(world: MazeWorld, item: keyof typeof SHOP) {
  state(world).gold += SHOP[item].cost;
  expect(world.dispatch({ type: 'buy', item })).toBe('ok');
}

/** Launches the next wave and returns its monster, spawned and not yet at a first cell. */
function launch(world: MazeWorld): Monster {
  expect(world.dispatch({ type: 'start-wave' })).toBe(true);
  world.step();
  return state(world).enemies[0];
}

function finish(world: MazeWorld) {
  for (let i = 0; i < 30000 && world.stats().phase === 'wave'; i++) world.step();
  expect(world.stats().phase).not.toBe('wave');
}

/** Share the route should wear off, from the config and the lengths the game displays. */
function expectedShare(world: MazeWorld): number {
  return SHOP.routeWear.hpSharePerAddedCell * Math.max(0, world.navigation.distance - world.naturalDistance);
}

describe('wall pack', () => {
  it('raises the wall limit within the palier stock, and keeps it', () => {
    const { cost, walls, stock } = SHOP.wallPack;
    const world = new MazeWorld(map(), lone(PLAIN));
    state(world).lives = 1_000_000;
    state(world).gold = 1_000_000;
    expect(world.stats()).toMatchObject({ wallLimit: LIMITS.walls, shopStock: { wallPack: stock } });
    for (let i = 0; i < LIMITS.walls; i++) expect(world.dispatch({ type: 'place', cell: at(i, 2) })).toBe('ok');
    expect(world.dispatch({ type: 'place', cell: at(LIMITS.walls, 2) })).toBe('limit');

    let limit: number = LIMITS.walls;
    for (let bought = 1; bought <= stock; bought++) {
      const { gold } = world.stats();
      expect(world.dispatch({ type: 'buy', item: 'wallPack' })).toBe('ok');
      // The pack raises the limit without giving walls: each is still paid when placed.
      expect(world.stats()).toMatchObject({ gold: gold - cost, wallLimit: limit + walls });
      for (let i = limit; i < limit + walls; i++) expect(world.dispatch({ type: 'place', cell: at(i, 2) })).toBe('ok');
      limit += walls;
      expect(world.stats().gold).toBe(gold - cost - walls * ECONOMY.wallCost);
      expect(world.dispatch({ type: 'place', cell: at(limit, 2) })).toBe('limit');
    }
    expect(world.dispatch({ type: 'buy', item: 'wallPack' })).toBe('sold-out');

    for (let i = 0; i < 3; i++) { launch(world); finish(world); }
    expect(world.dispatch({ type: 'next-tier' })).toBe(true);
    expect(world.stats()).toMatchObject({ wallLimit: limit, shopStock: { wallPack: stock } });
  });
});

describe('route wear: purchase', () => {
  it('is sold once per run, even across paliers', () => {
    const world = new MazeWorld(map(), lone(PLAIN));
    state(world).lives = 1_000_000;
    buy(world, 'routeWear');
    state(world).gold = SHOP.routeWear.cost;
    for (let i = 0; i < 3; i++) { launch(world); finish(world); }
    expect(world.dispatch({ type: 'next-tier' })).toBe(true);
    expect(world.stats()).toMatchObject({ routeWear: true, shopStock: { routeWear: 0 } });
    expect(world.dispatch({ type: 'buy', item: 'routeWear' })).toBe('sold-out');
  });

  it('changes nothing when refused', () => {
    const poor = new MazeWorld(map(), lone(PLAIN));
    state(poor).gold = SHOP.routeWear.cost - 1;
    const busy = new MazeWorld(map(), lone(PLAIN));
    launch(busy);
    state(busy).gold = SHOP.routeWear.cost;
    for (const [world, result] of [[poor, 'gold'], [busy, 'locked']] as const) {
      const before = world.stats(), revision = world.revision;
      expect(world.dispatch({ type: 'buy', item: 'routeWear' })).toBe(result);
      expect(world.stats()).toEqual(before);
      expect(world.revision).toBe(revision);
    }
  });

  it('is to buy again in a new run, with every counter back to zero', () => {
    const world = new MazeWorld(map(), lone(PLAIN));
    zigzag(world);
    buy(world, 'wallPack');
    buy(world, 'routeWear');
    launch(world);
    finish(world);
    expect(world.stats().routeDamageTotal).toBeGreaterThan(0);
    world.dispatch({ type: 'restart-waves' });
    expect(world.stats()).toEqual(new MazeWorld(map(), lone(PLAIN)).stats());
    expect(world.stats()).toMatchObject({ lives: GAME.startingLives, wallLimit: LIMITS.walls, routeWear: false,
      routeDamageWave: 0, routeDamageTotal: 0, damage: 0, shopStock: { wallPack: SHOP.wallPack.stock, routeWear: SHOP.routeWear.stock } });
  });
});

describe('route wear: during a wave', () => {
  it('leaves monsters whole until it is bought', () => {
    const world = new MazeWorld(map(), lone(PLAIN));
    zigzag(world);
    const monster = launch(world);
    finish(world);
    expect(monster.hp).toBe(monster.maxHp);
    expect(world.stats().damage).toBe(0);
  });

  it('takes exactly its share off a monster that reaches the exit, armored or jumping', () => {
    for (const [id, jumps] of [[PLAIN, false], [ARMORED, false], [BLINKER, true]] as const) {
      const world = new MazeWorld(map(), lone(id));
      zigzag(world);
      buy(world, 'routeWear');
      const share = expectedShare(world);
      expect(share).toBeGreaterThan(0);
      expect(world.routeWearShare).toBeCloseTo(share);
      const monster = launch(world);
      let jumped = 0;
      for (let i = 0; i < 30000 && world.stats().phase === 'wave'; i++) {
        // A jump every second, asked for directly: a real one needs a tower, which would add its damage.
        if (jumps && i % 30 === 0) monster.survive(world.ticks + i);
        world.step();
        jumped += world.combatJumps.length;
      }
      expect(jumped > 0).toBe(jumps);
      expect(monster.maxHp - monster.hp).toBeCloseTo(monster.maxHp * share, 6);
      expect(world.stats().routeDamageWave).toBeCloseTo(monster.maxHp * share, 6);
      expect(world.stats().damage).toBeCloseTo(world.stats().routeDamageTotal, 6);
    }
  });

  it('costs nothing without added cells, and never heals on a shorter route', () => {
    // A rock on row 0 makes the hand-written map's route longer than it could be.
    const world = new MazeWorld(map([at(5, 0)]), lone(PLAIN));
    state(world).lives = 1_000_000;
    buy(world, 'routeWear');
    for (const shortened of [false, true]) {
      if (shortened) {
        state(world).gold = ECONOMY.rockRemovalCost;
        expect(world.dispatch({ type: 'break-rock', cell: at(5, 0) })).toBe('ok');
        expect(world.navigation.distance).toBeLessThan(world.naturalDistance);
      }
      expect(world.routeWearShare).toBe(0);
      const monster = launch(world);
      finish(world);
      expect(monster.hp).toBe(monster.maxHp);
    }
  });

  it('is not a hit: no jump, and the cooldown stays ready', () => {
    const world = new MazeWorld(map(), lone(BLINKER));
    zigzag(world);
    buy(world, 'routeWear');
    const monster = launch(world);
    for (let i = 0; i < 200; i++) {
      world.step();
      expect(world.combatJumps).toEqual([]);
    }
    expect(monster.hp).toBeLessThan(monster.maxHp);
    expect(monster.ability(world.ticks)).toEqual({ kind: 'blink', ready: true });
  });

  /** Steps until the route kills the monster. */
  function wearOut(world: MazeWorld) {
    for (let i = 0; i < 600; i++) {
      world.step();
      if (world.combatOutcomes.some(outcome => outcome.kind === 'kill')) return;
    }
    throw new Error('The route never killed the monster.');
  }

  it('kills like a tower: lives, respawn in place, slow removed and overkill lost', () => {
    const world = new MazeWorld(map(), lone(PLAIN));
    zigzag(world);
    buy(world, 'routeWear');
    const monster = launch(world);
    Object.assign(monster, { hp: 0.001, slowedUntil: 1_000 });
    const before = world.stats();
    wearOut(world);
    const lives = monster.stats.lives;
    expect(world.stats()).toMatchObject({ lives: before.lives + lives, killed: before.killed + 1, livesGained: before.livesGained + lives });
    expect(world.stats().waveTally.kills).toBe(before.waveTally.kills + 1);
    expect(world.combatOutcomes).toMatchObject([{ kind: 'kill', enemy: monster.id, lives }]);
    // Back on the cell it had just reached, at the health of its next life.
    expect(monster).toMatchObject({ deaths: 1, hp: respawnHp(monster.stats.hp, 1), maxHp: respawnHp(monster.stats.hp, 1), slowedUntil: 0 });
    expect(world.combatOutcomes[0].point).toEqual({ x: monster.cell % WIDTH, y: Math.floor(monster.cell / WIDTH) });
    expect(world.stats().damage - before.damage).toBeCloseTo(0.001, 9);
    // The same share applies to the new maximum health.
    const { hp } = monster, cell = monster.cell;
    stepUntil(world, () => monster.cell !== cell);
    expect(hp - monster.hp).toBeCloseTo(monster.maxHp * expectedShare(world) / world.navigation.distance, 9);
  });

  it('leaves what a tower can hit on the same tick', () => {
    const world = new MazeWorld(map(), lone(PLAIN));
    zigzag(world);
    buy(world, 'routeWear');
    state(world).gold = ECONOMY.towerCost;
    expect(world.dispatch({ type: 'place', cell: at(1, 1), tower: 'long' })).toBe('ok');
    const monster = launch(world);
    // One tick away from its first cell, where it dies: the tower is ready for that very tick.
    Object.assign(monster, { hp: 0.001, progress: 1 - monster.cellsPerSecond / SIMULATION.tickRate });
    state(world).towers.get(at(1, 1))!.readyAt = 0;
    world.step();
    expect(monster.deaths).toBe(1);
    expect(monster.hp).toBe(respawnHp(monster.stats.hp, 1) - TOWERS.long.damage);
  });

  it('lets a jump under way reach its end after killing', () => {
    const world = new MazeWorld(map(), lone(BLINKER));
    zigzag(world);
    buy(world, 'routeWear');
    const monster = launch(world);
    monster.hp = 0.001;
    monster.survive(world.ticks);
    world.step();
    expect(monster.deaths).toBe(1);
    expect(world.combatJumps[0].path).toHaveLength(BLINK.cells + 2);
  });

  it('gives the same result at every combat speed', () => {
    const run = (speed: number | 'instant') => {
      const world = new MazeWorld(generateMap('LIME-019'), lone(PLAIN));
      for (const cell of world.navigation.routes.flat()) {
        if (world.structureCounts.walls >= 6) break;
        const before = world.navigation.distance;
        state(world).gold = ECONOMY.wallCost;
        if (world.dispatch({ type: 'place', cell }) === 'ok' && world.navigation.distance <= before) world.dispatch({ type: 'remove', cell });
      }
      buy(world, 'routeWear');
      for (let i = 0; i < 3; i++) {
        world.dispatch({ type: 'start-wave' });
        while (world.stats().phase === 'wave') {
          // Out of time at once: an instant wave spread over many frames must not differ either.
          if (speed === 'instant') fastForward(world, () => true);
          else for (let n = 0; n < speed; n++) world.step();
        }
      }
      return world.stats();
    };
    const reference = run(1);
    expect(reference.routeDamageTotal).toBeGreaterThan(0);
    for (const speed of [2, 5, 10, 'instant'] as const) expect(run(speed)).toEqual(reference);
  });

  it('plays an instant wave out in one go, and nothing outside a wave', () => {
    const world = new MazeWorld(generateMap('LIME-019'), lone(PLAIN));
    expect(fastForward(world, () => false)).toBe(0);
    world.dispatch({ type: 'start-wave' });
    expect(fastForward(world, () => false)).toBeGreaterThan(0);
    expect(world.stats()).toMatchObject({ phase: 'preparation', completed: 1, active: 0, waiting: 0 });
  });
});
