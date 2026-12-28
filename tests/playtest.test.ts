import { it, expect, vi } from 'vitest';
import { ECONOMY, GAME, LIMITS, SHOP, upgradeCost, WAVES, waveSchedule } from '../src/game/config';
import { monsterStats } from '../src/game/monster';
import type { TowerKind, UpgradeTrack } from '../src/game/config';
import { generateMap } from '../src/game/generation';
import { neighbors } from '../src/game/grid';
import { replayRun, saveRun } from '../src/game/save';
import { MazeWorld } from '../src/game/world';

// The real game with gold and lives to spare, so that the whole plan unfolds whatever the balance.
// They are set in the config, not in the world: the save is played again from its real start.
vi.mock('../src/game/config', async (importOriginal) => {
  const config = await importOriginal<typeof import('../src/game/config')>();
  return {
    ...config,
    GAME: { ...config.GAME, startingLives: 100_000 },
    ECONOMY: { ...config.ECONOMY, startingGold: 100_000 },
  };
});

const BUILD_ORDER: readonly TowerKind[] = ['long', 'freeze', 'short', 'dual', 'long'];
const TRACKS: readonly UpgradeTrack[] = ['damage', 'speed'];

/**
 * Plays the default seed to its last wave (lengthen the route with a few walls, build towers within
 * the limit, buy the route wear, then upgrade before every wave) and checks the bookkeeping against
 * config.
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
    spent += ECONOMY.wallCost;
    if (world.navigation.distance > before) continue;
    expect(world.dispatch({ type: 'remove', cell })).toBe('ok');
    spent -= ECONOMY.wallRefund;
  }
  expect(world.routeWearShare).toBeGreaterThan(0);
  // Cells beside the route but not on it, so the plan follows the map whatever the generator does.
  const route = new Set(world.navigation.routes.flat());
  const sites = [...new Set([...route].flatMap(cell => neighbors(world.map, cell)))]
    .filter(cell => !route.has(cell) && world.preview('place', cell, 'long') === 'ok');
  const levels = new Map<number, Record<UpgradeTrack, number>>();
  BUILD_ORDER.slice(0, LIMITS.towers).forEach((tower, i) => {
    expect(world.dispatch({ type: 'place', cell: sites[i], tower })).toBe('ok');
    spent += ECONOMY.towerCost;
    levels.set(sites[i], { damage: 0, speed: 0 });
  });
  expect(world.dispatch({ type: 'buy', item: 'routeWear' })).toBe('ok');
  spent += SHOP.routeWear.cost;

  while (world.stats().phase === 'preparation') {
    // One more level of each track on every tower, as long as the purse allows.
    for (const [cell, bought] of levels) {
      for (const track of TRACKS) {
        const cost = upgradeCost(bought[track]);
        if (world.stats().gold < cost) continue;
        expect(world.dispatch({ type: 'upgrade', cell, track })).toBe('ok');
        spent += cost;
        bought[track]++;
      }
    }
    expect(world.dispatch({ type: 'start-wave' })).toBe(true);
    for (let i = 0; i < 30000 && world.stats().phase === 'wave'; i++) world.step();
    expect(world.stats().phase).not.toBe('wave');
  }

  // Killed monsters respawn, so every scheduled monster eventually exits and costs its lives.
  const stats = world.stats();
  const schedule = WAVES.flatMap(waveSchedule);
  expect(stats).toMatchObject({ phase: 'victory', completed: WAVES.length, finished: schedule.length });
  expect(stats.livesLost).toBe(schedule.reduce((sum, spawn) => sum + monsterStats(spawn).lives, 0));

  // Gold: starting purse, minus every purchase, plus one reward per completed wave (no kill bounty).
  expect(stats.gold).toBe(ECONOMY.startingGold - spent + stats.completed * ECONOMY.waveReward);

  // Lives: kills give back, exits cost.
  expect(stats.killed).toBeGreaterThan(0);
  expect(stats.lives).toBe(GAME.startingLives + stats.livesGained - stats.livesLost);
  expect(stats.livesGained).toBeGreaterThanOrEqual(stats.killed);

  // Damage: the global score is exactly the sum of what each tower dealt and the route wore off.
  const towers = world.towerViews();
  expect(stats.routeDamageTotal).toBeGreaterThan(0);
  expect(towers.reduce((sum, tower) => sum + tower.damageTotal, stats.routeDamageTotal)).toBeCloseTo(stats.damage);

  // Upgrades: each tower holds exactly the levels that were bought, some on both tracks.
  expect(towers).toHaveLength(levels.size);
  for (const tower of towers) {
    expect(tower.levels).toEqual(levels.get(tower.cell));
    expect(Math.min(tower.levels.damage, tower.levels.speed)).toBeGreaterThan(0);
  }

  // Save: the player's commands alone lead to the same end.
  const replay = replayRun(generateMap('LIME-019'), saveRun(world));
  let step = replay.next();
  while (!step.done) step = replay.next();
  expect(step.value?.stats()).toEqual(stats);
  expect(step.value?.towerViews()).toEqual(towers);
});
