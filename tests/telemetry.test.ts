import { describe, expect, it } from 'vitest';
import { BUFFER_LIMIT, BufferedCapture } from '../src/analytics/buffer';
import type { CaptureClient } from '../src/analytics/buffer';
import { SCHEMA_VERSION } from '../src/analytics/events';
import type { AnalyticsEvent, GameContext, GameEventName, GameEvents } from '../src/analytics/events';
import { GameTelemetry } from '../src/analytics/telemetry';
import type { RunTrace } from '../src/analytics/telemetry';
import { ECONOMY, LIMITS, SHOP, SIMULATION, SPECIES, TOWER_REFUND, TOWERS, upgradeCost, waveSchedule } from '../src/game/config';
import type { SpeciesId, TowerKind, Wave } from '../src/game/config';
import type { MazeMap } from '../src/game/grid';
import { MazeWorld } from '../src/game/world';

// The route runs along row 0; rows 1 and 2 are free to build on.
const LENGTH = 80;
function map(seed: string): MazeMap {
  return { width: LENGTH, height: 3, seed, terrain: new Set([LENGTH * 3 - 1]),
    spawn: 0, checkpoints: [LENGTH - 3, LENGTH - 2, LENGTH - 1], exit: LENGTH * 2 - 1 };
}
const ROW_1 = LENGTH;
const ROW_2 = LENGTH * 2;

const PLAIN = (Object.keys(SPECIES) as SpeciesId[]).find(species => (SPECIES[species].armor ?? 0) === 0)!;
const TEST_WAVES: readonly Wave[] = [
  { groups: [{ species: PLAIN, count: 3, startTick: 0, intervalTicks: 30 }] },
  { groups: [{ species: PLAIN, count: 2, startTick: 0, intervalTicks: 30 }] },
  { groups: [{ species: PLAIN, count: 1, startTick: 0, intervalTicks: 0 }] },
];
const TOWER_KINDS = Object.keys(TOWERS) as TowerKind[];

type Internals = { lives: number; gold: number };
function state(world: MazeWorld) { return world as unknown as Internals; }

/** Drives a world and the telemetry the way the page does, on a clock the test sets. */
class Page {
  readonly events: AnalyticsEvent[] = [];
  time = 0;
  private ids = 0;
  telemetry = this.visit();
  world!: MazeWorld;
  ticks = 0;

  constructor(seed = 'A') { this.open(seed); }

  private visit() {
    return new GameTelemetry({
      sink: event => this.events.push(event),
      now: () => this.time,
      newId: () => `game-${++this.ids}`,
      gameVersion: 'test',
      environment: 'development',
    });
  }

  private open(seed: string) {
    this.world = new MazeWorld(map(seed), TEST_WAVES);
    // Lives enough to survive every undefended wave, unless a test lowers them.
    state(this.world).lives = 1_000_000;
    // React StrictMode runs effects twice.
    this.telemetry.mapReady(this.world);
    this.telemetry.mapReady(this.world);
  }

  generate(seed: string) {
    this.telemetry.leaving(this.world, 'generate');
    this.open(seed);
  }

  /** What the browser gives back of the trace saved with the run. */
  saved(): RunTrace { return JSON.parse(JSON.stringify(this.telemetry.trace(this.world))); }

  /** Takes a run up again. Its own world stands for the replay, which the save tests hold to be identical. */
  resume(world: MazeWorld, trace: RunTrace) {
    this.world = world;
    this.telemetry.resumed(world, trace);
    this.telemetry.mapReady(world);
  }

  /** Closes the page, then resumes the run in a new one, whose clock starts over. */
  reload() {
    this.telemetry.pageLeft();
    const trace = this.saved();
    this.time = 0;
    this.telemetry = this.visit();
    this.resume(this.world, trace);
  }

  launch() {
    expect(this.world.dispatch({ type: 'start-wave' })).toBe(true);
    this.telemetry.waveLaunched(this.world);
  }

  /** Steps until the wave ends, observing after every step as the stats publisher does. */
  play(limit = Infinity) {
    for (let i = 0; i < limit && this.world.stats().phase === 'wave'; i++) {
      this.world.step();
      this.ticks++;
      this.telemetry.observe(this.world);
      this.telemetry.observe(this.world);
    }
  }

  restart() {
    this.telemetry.leaving(this.world, 'restart');
    this.world.dispatch({ type: 'restart-waves' });
    state(this.world).lives = 1_000_000;
  }

  continueTier() {
    expect(this.world.dispatch({ type: 'next-tier' })).toBe(true);
    this.telemetry.tierContinued();
  }

  names(): GameEventName[] { return this.events.map(event => event.name); }
  last<N extends GameEventName>(name: N): GameContext & GameEvents[N] {
    const found = this.events.filter(event => event.name === name);
    expect(found.length).toBeGreaterThan(0);
    return found[found.length - 1].properties as GameContext & GameEvents[N];
  }
}

describe('game telemetry', () => {
  it('starts one game at the first accepted launch, on the seed finally played', () => {
    const page = new Page('A');
    state(page.world).gold = ECONOMY.wallCost;
    expect(page.world.dispatch({ type: 'place', cell: ROW_2 + 5 })).toBe('ok');
    expect(page.world.dispatch({ type: 'place', cell: ROW_2 + 6 })).toBe('gold');
    page.generate('B');
    page.time = 1000;
    page.generate('C');
    expect(page.events).toEqual([]);
    page.time = 4000;
    page.launch();
    expect(page.names()).toEqual(['game_started', 'wave_started']);
    const started = page.last('game_started');
    expect(started).toEqual({ schema_version: SCHEMA_VERSION, game_version: 'test', environment: 'development',
      game_id: 'game-1', seed: 'C', tier: 1, wave: 1, waves_per_tier: TEST_WAVES.length,
      natural_path_length: page.world.navigation.distance });
    expect(page.last('wave_started')).toMatchObject({ game_id: 'game-1', seed: 'C', prep_ms: 3000 });
  });

  it('plays a palier as one start, a start and a report per wave, and one palier report', () => {
    const page = new Page();
    for (let i = 0; i < TEST_WAVES.length; i++) {
      page.launch();
      page.play();
    }
    expect(page.events).toHaveLength(1 + 2 * TEST_WAVES.length + 1);
    expect(page.names()).toEqual(['game_started',
      ...TEST_WAVES.flatMap(() => ['wave_started', 'wave_completed']), 'tier_completed']);
    expect(page.events.every(event => event.properties.game_id === 'game-1')).toBe(true);
    expect(page.events.filter(event => event.name === 'wave_completed').map(event => event.properties.wave))
      .toEqual(TEST_WAVES.map((_, i) => i + 1));
    const stats = page.world.stats();
    expect(page.last('tier_completed')).toMatchObject({ tier: 1, wave: TEST_WAVES.length,
      completed_waves: TEST_WAVES.length, lives: stats.lives, gold: stats.gold });

    // The next palier stays in the same game, from its wave 1, with fresh wave counters.
    page.continueTier();
    page.launch();
    page.play();
    const [started, completed] = page.events.slice(-2);
    expect(started).toMatchObject({ name: 'wave_started', properties: { game_id: 'game-1', tier: 2, wave: 1 } });
    expect(completed).toMatchObject({ name: 'wave_completed', properties: { tier: 2, wave: 1, result: 'cleared',
      exits: waveSchedule(TEST_WAVES[0]).length } });
    expect(page.names().filter(name => name === 'tier_completed')).toHaveLength(1);
  });

  it('reports a defeat, then links the replay on the same map', () => {
    const page = new Page('A');
    state(page.world).lives = 1;
    page.launch();
    page.play();
    expect(page.names()).toEqual(['game_started', 'wave_started', 'wave_completed', 'game_over']);
    expect(page.last('wave_completed')).toMatchObject({ result: 'defeat', lives: 0, exits: 1, lives_lost: 1 });
    expect(page.last('game_over')).toMatchObject({ game_id: 'game-1', tier: 1, wave: 1, completed_waves: 0, lives: 0 });

    // Resetting a lost game abandons nothing; the link waits for the next launch.
    page.restart();
    expect(page.events).toHaveLength(4);
    page.launch();
    expect(page.names().slice(4)).toEqual(['game_restarted', 'game_started', 'wave_started']);
    const link = { game_id: 'game-2', previous_game_id: 'game-1', same_seed: true };
    expect(page.last('game_restarted')).toMatchObject({ ...link, previous_result: 'defeat', seed: 'A', tier: 1, wave: 1 });
    expect(page.last('game_started')).toMatchObject(link);
    expect(page.last('wave_started')).toMatchObject({ game_id: 'game-2' });
  });

  it('keeps the defeated game as the reference across several new maps', () => {
    const page = new Page('A');
    state(page.world).lives = 1;
    page.launch();
    page.play();
    page.generate('B');
    page.generate('A');
    page.launch();
    expect(page.last('game_restarted')).toMatchObject({ previous_game_id: 'game-1', same_seed: true, previous_result: 'defeat' });
  });

  it('abandons once on a reset in combat, invents no wave report and links a single replay', () => {
    const page = new Page('A');
    page.launch();
    page.play(5);
    page.restart();
    expect(page.names()).toEqual(['game_started', 'wave_started', 'game_abandoned']);
    expect(page.last('game_abandoned')).toMatchObject({ game_id: 'game-1', phase: 'wave', reason: 'restart', tier: 1, wave: 1, completed_waves: 0 });
    page.generate('B');
    page.generate('C');
    page.launch();
    expect(page.names().filter(name => name === 'game_abandoned')).toHaveLength(1);
    expect(page.names().filter(name => name === 'game_restarted')).toHaveLength(1);
    expect(page.names()).not.toContain('wave_completed');
    expect(page.last('game_restarted')).toMatchObject({ game_id: 'game-2', previous_game_id: 'game-1', same_seed: false, previous_result: 'abandoned', seed: 'C' });
  });

  it('abandons on a new map between waves, referring to the last wave played', () => {
    const page = new Page('A');
    page.launch();
    page.play();
    page.generate('B');
    expect(page.last('game_abandoned')).toMatchObject({ phase: 'preparation', reason: 'generate', seed: 'A', tier: 1, wave: 1, completed_waves: 1 });
  });

  it('ties a reset right after a new palier to the last wave of the previous one', () => {
    const page = new Page();
    for (let i = 0; i < TEST_WAVES.length; i++) { page.launch(); page.play(); }
    page.continueTier();
    page.restart();
    expect(page.last('game_abandoned')).toMatchObject({ phase: 'preparation', reason: 'restart', tier: 1, wave: TEST_WAVES.length,
      completed_waves: TEST_WAVES.length });
  });

  it('treats a replay from the victory screen as a relaunch after a cleared palier', () => {
    const page = new Page('A');
    for (let i = 0; i < TEST_WAVES.length; i++) { page.launch(); page.play(); }
    page.restart();
    expect(page.names()).not.toContain('game_abandoned');
    page.launch();
    expect(page.last('game_restarted')).toMatchObject({ previous_game_id: 'game-1', same_seed: true, previous_result: 'tier_cleared' });
  });

  it('separates spending from refunds and measures durations as defined', () => {
    const page = new Page();
    const { world } = page;
    const upgrade = upgradeCost(0);
    state(world).gold = 2 * ECONOMY.towerCost + ECONOMY.wallCost + upgrade;
    expect(world.dispatch({ type: 'place', cell: ROW_1 + 1, tower: 'long' })).toBe('ok');
    expect(world.dispatch({ type: 'place', cell: ROW_1 + 2, tower: 'dual' })).toBe('ok');
    expect(world.dispatch({ type: 'remove', cell: ROW_1 + 2 })).toBe('ok');
    expect(world.dispatch({ type: 'place', cell: ROW_2 + 5 })).toBe('ok');
    expect(world.dispatch({ type: 'move', from: ROW_1 + 1, to: ROW_1 + 3 })).toBe('ok');
    // Refused commands cost nothing.
    expect(world.dispatch({ type: 'break-rock', cell: LENGTH * 3 - 1 })).toBe('gold');
    page.time = 5000;
    page.launch();
    expect(page.last('wave_started')).toMatchObject({ prep_ms: 5000, wall_count: 1, tower_count_long: 1, tower_count_dual: 0,
      tower_count_freeze: 0, tower_count_short: 0, gold: upgrade + TOWER_REFUND,
      path_length: world.navigation.distance, tower_limit: world.towerLimit });

    page.play(3);
    expect(world.dispatch({ type: 'upgrade', cell: ROW_1 + 3, track: 'damage' })).toBe('ok');
    // A pause stands the game clock still; speed only changes how often steps run.
    page.time = 6000;
    page.telemetry.setPaused(true);
    page.telemetry.setPaused(true);
    page.time = 9000;
    page.telemetry.setPaused(false);
    page.time = 10_000;
    const startTicks = page.ticks - 3;
    page.play();
    const report = page.last('wave_completed');
    const towers = world.towerViews();
    expect(report).toMatchObject({
      result: 'cleared',
      gold_spent: 2 * ECONOMY.towerCost + ECONOMY.wallCost + upgrade,
      gold_refunded: TOWER_REFUND,
      prep_ms: 5000,
      combat_ms: Math.round((page.ticks - startTicks) * 1000 / SIMULATION.tickRate),
      damage_long: towers[0].damageWave,
      gold: world.stats().gold,
      kills: world.stats().waveTally.kills,
    });
    expect(report.damage_long).toBeGreaterThan(0);
    for (const kind of TOWER_KINDS) expect(report).toHaveProperty(`damage_${kind}`);
    expect(report.damage_dual + report.damage_freeze + report.damage_short).toBe(0);

    // The next wave counts only what was spent since: here, nothing.
    page.time = 11_000;
    page.launch();
    page.play();
    expect(page.last('wave_completed')).toMatchObject({ gold_spent: 0, gold_refunded: 0, prep_ms: 1000 });

    page.time = 12_000;
    const { damage, lives, gold } = world.stats();
    page.restart();
    expect(page.last('game_abandoned')).toMatchObject({ duration_ms: 12_000 - 5000 - 3000, completed_waves: 2,
      total_damage: Math.round(damage), lives, gold });
  });

  it('reports the shop purchases and what the route wore off, in whole damage', () => {
    const page = new Page();
    const { world } = page;
    state(world).gold = SHOP.wallPack.cost + SHOP.routeWear.cost + ECONOMY.wallCost;
    // A wall on the route forces a detour, which the route can then wear monsters on.
    expect(world.dispatch({ type: 'place', cell: 5 })).toBe('ok');
    page.launch();
    expect(page.last('wave_started')).toMatchObject({ wall_limit: LIMITS.walls, route_wear: 0 });
    page.play();
    expect(page.last('wave_completed')).toMatchObject({ damage_route: 0 });

    state(world).gold = SHOP.wallPack.cost + SHOP.routeWear.cost;
    expect(world.dispatch({ type: 'buy', item: 'wallPack' })).toBe('ok');
    expect(world.dispatch({ type: 'buy', item: 'routeWear' })).toBe('ok');
    const share = SHOP.routeWear.hpSharePerAddedCell * (world.navigation.distance - world.naturalDistance);
    page.launch();
    expect(page.last('wave_started')).toMatchObject({ wall_limit: LIMITS.walls + SHOP.wallPack.walls });
    expect(page.last('wave_started').route_wear).toBeCloseTo(share, 4);
    page.play();
    const report = page.last('wave_completed');
    expect(report.damage_route).toBe(Math.round(world.stats().routeDamageWave));
    expect(report.damage_route).toBeGreaterThan(0);

    page.restart();
    expect(page.last('game_abandoned').total_damage).toBe(Math.round(report.damage_route));
  });

  it('carries every common property, with numbered paliers and waves, on every event', () => {
    const page = new Page('S');
    state(page.world).lives = 2;
    page.launch(); page.play();
    page.restart();
    state(page.world).lives = 1;
    page.launch(); page.play();
    for (const { properties } of page.events) {
      expect(properties).toMatchObject({ schema_version: SCHEMA_VERSION, game_version: 'test', environment: 'development', seed: 'S',
        waves_per_tier: TEST_WAVES.length });
      expect(properties.tier).toBeGreaterThanOrEqual(1);
      expect(properties.wave).toBeGreaterThanOrEqual(1);
    }
  });

  it('reports upgrades, demolitions and combat speed, and the map as generated', () => {
    const page = new Page();
    const { world } = page;
    const natural = world.navigation.distance;
    const cells = [ROW_1 + 1, ROW_1 + 3];
    state(world).gold = 2 * ECONOMY.towerCost + 3 * upgradeCost(0) + ECONOMY.rockRemovalCost + ECONOMY.wallCost;
    for (const cell of cells) expect(world.dispatch({ type: 'place', cell, tower: 'long' })).toBe('ok');
    for (const cell of cells) expect(world.dispatch({ type: 'upgrade', cell, track: 'damage' })).toBe('ok');
    expect(world.dispatch({ type: 'upgrade', cell: cells[0], track: 'speed' })).toBe('ok');
    expect(world.dispatch({ type: 'break-rock', cell: LENGTH * 3 - 1 })).toBe('ok');
    // A wall on the route forces a detour, which the natural length ignores.
    expect(world.dispatch({ type: 'place', cell: 5 })).toBe('ok');
    expect(world.navigation.distance).toBeGreaterThan(natural);
    page.telemetry.setSpeed(5);
    page.launch();
    expect(page.last('wave_started')).toMatchObject({ damage_level_long: 2, speed_level_long: 1, damage_level_dual: 0,
      rocks_broken: 1, combat_speed: 5, natural_path_length: natural });
    page.telemetry.setSpeed(10);
    page.play();
    expect(page.last('wave_completed')).toMatchObject({ combat_speed: 10 });
  });

  it('reports leaving the page only while a game is under way, without ending it', () => {
    const page = new Page();
    page.telemetry.pageLeft();
    expect(page.events).toEqual([]);
    page.launch();
    page.play(3);
    page.telemetry.pageLeft();
    expect(page.last('game_left')).toMatchObject({ game_id: 'game-1', phase: 'wave', completed_waves: 0 });
    // The browser may restore the page: the wave still gets its report.
    state(page.world).lives = 1;
    page.play();
    expect(page.last('wave_completed')).toMatchObject({ game_id: 'game-1', result: 'defeat' });
    page.telemetry.pageLeft();
    expect(page.names().filter(name => name === 'game_left')).toHaveLength(1);
  });

  it('tells the same story of a run, whether or not it was left and resumed along the way', () => {
    /** Plays the same run every time, handing over at each point where a player may leave. */
    function story(pause: (page: Page) => void): AnalyticsEvent[] {
      const page = new Page();
      const { world } = page;
      const then = (ms: number) => { page.time += ms; pause(page); };
      const buy = () => {
        state(world).gold = upgradeCost(0) * 10;
        expect(world.dispatch({ type: 'upgrade', cell: ROW_1 + 1, track: 'damage' })).toBe('ok');
      };
      state(world).gold = ECONOMY.towerCost + ECONOMY.wallCost;
      expect(world.dispatch({ type: 'place', cell: ROW_1 + 1, tower: 'long' })).toBe('ok');
      then(1000);
      expect(world.dispatch({ type: 'place', cell: ROW_2 + 5 })).toBe('ok');
      expect(world.dispatch({ type: 'remove', cell: ROW_2 + 5 })).toBe('ok');
      page.time += 200;
      for (let i = 0; i < TEST_WAVES.length; i++) {
        page.launch();
        then(30);
        page.play(40);
        buy();
        then(4000);
        page.telemetry.setPaused(true);
        then(500);
        page.telemetry.setPaused(false);
        page.play();
        then(70);
        if (world.stats().phase === 'victory') break;
        buy();
        then(600);
      }
      page.continueTier();
      then(8000);
      page.launch();
      page.play(10);
      page.time += 9;
      page.restart();
      return page.events;
    }

    const events = story(page => page.reload());
    const visits = events.filter(({ name }) => name === 'game_left' || name === 'game_resumed');
    expect(events.filter(event => !visits.includes(event))).toEqual(story(() => {}));
    // Every departure is answered by a return, on the same figures.
    expect(new Set(visits.map(({ properties }) => 'phase' in properties && properties.phase))).toEqual(new Set(['preparation', 'wave', 'victory']));
    for (let i = 0; i < visits.length; i += 2) {
      expect(visits[i].name).toBe('game_left');
      expect(visits[i + 1]).toEqual({ name: 'game_resumed', properties: visits[i].properties });
    }
  });

  it('takes a game up again on its seed after another one, and links its replay to it', () => {
    const page = new Page('A');
    const first = page.world;
    page.launch();
    page.time = 100;
    page.play();
    const trace = page.saved();
    page.generate('B');
    page.launch();
    page.telemetry.setPaused(true);
    page.time = 5000;
    page.telemetry.setPaused(false);
    page.play();
    page.time = 9000;
    page.telemetry.leaving(page.world, 'generate');
    page.resume(first, trace);
    expect(page.last('game_abandoned')).toMatchObject({ game_id: 'game-2', seed: 'B' });
    expect(page.last('game_resumed')).toMatchObject({ game_id: 'game-1', seed: 'A', tier: 1, wave: 1, completed_waves: 1, phase: 'preparation', duration_ms: 100 });

    state(first).lives = 1;
    page.launch();
    page.play();
    expect(page.names().slice(-4)).toEqual(['game_resumed', 'wave_started', 'wave_completed', 'game_over']);
    expect(page.last('game_over')).toMatchObject({ game_id: 'game-1', wave: 2 });
    page.restart();
    page.launch();
    expect(page.last('game_restarted')).toMatchObject({ game_id: 'game-3', previous_game_id: 'game-1', same_seed: true, previous_result: 'defeat' });
  });

  it('stays silent on a run that began unmeasured, however often it is resumed', () => {
    const page = new Page();
    // Launched before the player agreed: the telemetry never heard of it.
    expect(page.world.dispatch({ type: 'start-wave' })).toBe(true);
    page.play();
    page.reload();
    page.launch();
    page.play(5);
    page.reload();
    page.play();
    expect(page.events).toEqual([]);
  });

  it('never lets a failing sink stop the game', () => {
    const world = new MazeWorld(map('A'), TEST_WAVES);
    const telemetry = new GameTelemetry({ sink: () => { throw new Error('blocked'); }, now: () => 0, newId: () => 'x', gameVersion: 'test', environment: 'development' });
    telemetry.mapReady(world);
    world.dispatch({ type: 'start-wave' });
    expect(() => telemetry.waveLaunched(world)).not.toThrow();
    for (let i = 0; i < 30000 && world.stats().phase === 'wave'; i++) { world.step(); telemetry.observe(world); }
    expect(world.stats().phase).toBe('preparation');
  });
});

describe('gold ledger', () => {
  it('counts debits and refunds of accepted commands only, and starts over with the run', () => {
    const world = new MazeWorld(map('A'), TEST_WAVES);
    state(world).gold = ECONOMY.towerCost + upgradeCost(0);
    world.dispatch({ type: 'place', cell: ROW_1 + 1, tower: 'short' });
    world.dispatch({ type: 'upgrade', cell: ROW_1 + 1, track: 'speed' });
    world.dispatch({ type: 'place', cell: ROW_1 + 2, tower: 'short' });
    world.dispatch({ type: 'move', from: ROW_1 + 1, to: ROW_1 + 4 });
    world.dispatch({ type: 'remove', cell: ROW_1 + 4 });
    expect(world.stats()).toMatchObject({ goldSpent: ECONOMY.towerCost + upgradeCost(0), goldRefunded: TOWER_REFUND });
    world.dispatch({ type: 'restart-waves' });
    expect(world.stats()).toMatchObject({ goldSpent: 0, goldRefunded: 0 });
  });
});

describe('buffered capture', () => {
  function recorder(): CaptureClient & { names: string[] } {
    const names: string[] = [];
    return { names, capture: name => { names.push(name); } };
  }

  it('hands queued events over once, in order, when the SDK is ready late', () => {
    const buffer = new BufferedCapture();
    buffer.capture('a', {}); buffer.capture('b', {});
    const client = recorder();
    buffer.ready(client);
    buffer.ready(client);
    buffer.capture('c', {});
    expect(client.names).toEqual(['a', 'b', 'c']);
  });

  it('keeps at most the limit while loading', () => {
    const buffer = new BufferedCapture();
    for (let i = 0; i < BUFFER_LIMIT + 10; i++) buffer.capture(`e${i}`, {});
    const client = recorder();
    buffer.ready(client);
    expect(client.names).toHaveLength(BUFFER_LIMIT);
    expect(client.names[0]).toBe('e0');
  });

  it('drops everything once the SDK is blocked or absent, without throwing', () => {
    const buffer = new BufferedCapture();
    buffer.capture('a', {});
    buffer.fail();
    const client = recorder();
    buffer.ready(client);
    buffer.capture('b', {});
    expect(client.names).toEqual([]);
    const throwing = new BufferedCapture();
    throwing.ready({ capture: () => { throw new Error('down'); } });
    expect(() => throwing.capture('c', {})).not.toThrow();
  });
});
