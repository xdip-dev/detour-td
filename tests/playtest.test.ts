import { it, expect } from 'vitest';
import { LIMITS } from '../src/game/config';
import type { TowerKind, UpgradeTrack } from '../src/game/config';
import { generateMap } from '../src/game/generation';
import { MazeWorld } from '../src/game/world';

it('plays all seven waves with five towers and their upgrades on the default seed', () => {
  const world = new MazeWorld(generateMap('LIME-019'));
  // A reproducible legal command sequence: the tower limit is filled first, then gold goes to upgrades.
  const towers: readonly (readonly [number, TowerKind])[] = [[248, 'long'], [229, 'freeze'], [204, 'short'], [228, 'dual'], [249, 'long']];
  expect(towers).toHaveLength(LIMITS.towers);
  const upgrades: readonly (readonly [number, UpgradeTrack])[][] = [
    [],
    [[248, 'damage'], [249, 'damage'], [228, 'damage']],
    [[248, 'speed'], [249, 'speed'], [228, 'speed']],
    [[248, 'damage'], [249, 'damage']],
    [[228, 'damage'], [248, 'speed']],
    [[249, 'speed'], [228, 'speed']],
    [[248, 'damage']],
  ];
  for (const [cell, tower] of towers) expect(world.dispatch({ type: 'place', cell, tower })).toBe('ok');
  for (const preparation of upgrades) {
    for (const [cell, track] of preparation) {
      expect(world.dispatch({ type: 'upgrade', cell, track })).toBe('ok');
    }
    expect(world.dispatch({ type: 'start-wave' })).toBe(true);
    for (let i = 0; i < 30000 && world.stats().phase === 'wave'; i++) world.step();
    expect(world.stats().phase).not.toBe('wave');
  }
  // Kills return the monster's lives and every monster eventually exits: 20 + 202 − 109 = 113.
  expect(world.stats()).toMatchObject({
    phase: 'victory', completed: 7, lives: 113, killed: 181, finished: 94,
    livesGained: 202, livesLost: 109, damage: 6396, gold: 37,
  });
  expect(world.structureAt(248)).toMatchObject({ type: 'tower', kind: 'long', levels: { damage: 3, speed: 2 } });
});
