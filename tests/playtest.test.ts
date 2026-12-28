import { it, expect } from 'vitest';
import { ECONOMY, GAME, LIMITS, SHOP, upgradeCost, WAVES, waveSchedule } from '../src/game/config';
import { monsterStats } from '../src/game/monster';
import type { TowerKind, UpgradeTrack } from '../src/game/config';
import { generateMap } from '../src/game/generation';
import { neighbors } from '../src/game/grid';
import { replayRun, saveRun } from '../src/game/save';
import { MazeWorld } from '../src/game/world';

const BUILD_ORDER: readonly TowerKind[] = ['long', 'freeze', 'short', 'dual', 'long'];
const TRACKS: readonly UpgradeTrack[] = ['damage', 'speed'];

/**
 * Plays the default seed to the end with an adaptive strategy (lengthen the route with a few walls,
 * build towers while gold and the tower limit allow, save for the route wear, then spend the rest
 * on upgrades) and checks the bookkeeping against config.
 * No expected value is hard-coded: every total is derived from the commands that succeeded, so
 * retuning prices, rewards, monsters or waves does not break the test unless an invariant breaks.
 */
it('plays the default seed to the end with consistent gold, lives, damage and upgrade bookkeeping', () => {
  const world = new MazeWorld(generateMap('LIME-019'));
  // A few walls on the route, each kept only if it lengthens it.
  let spent = 0;
  for (const cell of world.navigation.routes.flat()) {
    if (world.structureCounts.walls >= 4) break;
    const before = world.navigation.distance;
    if (world.dispatch({ type: 'place', cell }) !== 'ok') continue;
    if (world.navigation.distance > before) spent += ECONOMY.wallCost;
    else expect(world.dispatch({ type: 'remove', cell })).toBe('ok');
  }
  expect(world.routeWearShare).toBeGreaterThan(0);
  // Cells beside the route but not on it, so the plan follows the map whatever the generator does.
  const route = new Set(world.navigation.routes.flat());
  const sites = [...new Set([...route].flatMap(cell => neighbors(world.map, cell)))]
    .filter(cell => !route.has(cell) && world.preview('place', cell, 'long') === 'ok');
  const plan = BUILD_ORDER.slice(0, LIMITS.towers).map((tower, i) => [sites[i], tower] as const);
  const built: number[] = [];
  const levels = new Map<number, Record<UpgradeTrack, number>>();

  function prepare() {
    for (const [cell, tower] of plan.slice(built.length)) {
      if (world.stats().gold < ECONOMY.towerCost) break;
      expect(world.dispatch({ type: 'place', cell, tower })).toBe('ok');
      spent += ECONOMY.towerCost;
      built.push(cell);
      levels.set(cell, { damage: 0, speed: 0 });
    }
    if (!world.stats().routeWear) {
      if (world.stats().gold < SHOP.routeWear.cost) return;
      expect(world.dispatch({ type: 'buy', item: 'routeWear' })).toBe('ok');
      spent += SHOP.routeWear.cost;
    }
    // Round-robin upgrades until nothing is affordable; costs grow, so this always ends.
    for (let upgraded = true; upgraded;) {
      upgraded = false;
      for (const cell of built) {
        for (const track of TRACKS) {
          const cost = upgradeCost(levels.get(cell)![track]);
          if (world.stats().gold < cost) continue;
          expect(world.dispatch({ type: 'upgrade', cell, track })).toBe('ok');
          spent += cost;
          levels.get(cell)![track]++;
          upgraded = true;
        }
      }
    }
  }

  while (world.stats().phase === 'preparation') {
    prepare();
    expect(world.dispatch({ type: 'start-wave' })).toBe(true);
    for (let i = 0; i < 30000 && world.stats().phase === 'wave'; i++) world.step();
    expect(world.stats().phase).not.toBe('wave');
  }

  const stats = world.stats();
  expect(built.length).toBeGreaterThan(0);
  expect(stats.killed).toBeGreaterThan(0);

  // Gold: starting purse, minus every purchase, plus one reward per completed wave (no kill bounty).
  expect(stats.gold).toBe(ECONOMY.startingGold - spent + stats.completed * ECONOMY.waveReward);

  // Lives: kills give back, exits cost, never below zero.
  expect(stats.lives).toBe(Math.max(0, GAME.startingLives + stats.livesGained - stats.livesLost));
  expect(stats.livesGained).toBeGreaterThanOrEqual(stats.killed);

  // Damage: the global score is exactly the sum of what each tower dealt and the route wore off.
  const towers = world.towerViews();
  expect(stats.routeDamageTotal).toBeGreaterThan(0);
  expect(towers.reduce((sum, tower) => sum + tower.damageTotal, stats.routeDamageTotal)).toBeCloseTo(stats.damage);

  // Upgrades: each tower holds exactly the levels that were bought.
  for (const tower of towers) expect(tower.levels).toEqual(levels.get(tower.cell));

  if (stats.phase === 'victory') {
    // Killed monsters respawn, so every scheduled monster eventually exits and costs its lives.
    const schedule = WAVES.flatMap(waveSchedule);
    expect(stats.completed).toBe(WAVES.length);
    expect(stats.finished).toBe(schedule.length);
    expect(stats.livesLost).toBe(schedule.reduce((sum, spawn) => sum + monsterStats(spawn).lives, 0));
  } else {
    expect(stats.phase).toBe('defeat');
    expect(stats.lives).toBe(0);
    expect(stats.completed).toBeLessThan(WAVES.length);
  }

  // Save: the player's commands alone lead to the same end.
  const replay = replayRun(generateMap('LIME-019'), saveRun(world));
  let step = replay.next();
  while (!step.done) step = replay.next();
  expect(step.value?.stats()).toEqual(stats);
  expect(step.value?.towerViews()).toEqual(towers);
});
