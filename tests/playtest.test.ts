import { it, expect } from 'vitest';
import { generateMap } from '../src/game/generation';
import { MazeWorld } from '../src/game/world';
import type { TowerKind } from '../src/game/config';

it('plays five waves with a mixed defense on the default seed', () => {
  const world = new MazeWorld(generateMap('LIME-019'));
  // A reproducible legal command sequence, also played through in the browser.
  const builds: readonly (readonly [number, TowerKind])[][] = [
    [[248, 'long'], [229, 'freeze'], [204, 'short'], [228, 'dual'], [249, 'long']],
    [[250, 'long']],
    [[251, 'long'], [230, 'dual']],
    [[206, 'long'], [231, 'dual']],
    [[227, 'long'], [232, 'dual']],
  ];
  for (const preparation of builds) {
    for (const [cell, tower] of preparation) {
      expect(world.dispatch({ type: 'place', cell, tower })).toBe('ok');
    }
    expect(world.dispatch({ type: 'start-wave' })).toBe(true);
    for (let i = 0; i < 30000 && world.stats().phase === 'wave'; i++) world.step();
    expect(world.stats().phase).not.toBe('wave');
  }
  expect(world.stats()).toMatchObject({ phase: 'victory', completed: 5, lives: 10, killed: 90, damage: 1490 });
});
