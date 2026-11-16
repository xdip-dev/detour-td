import { it, expect } from 'vitest';
import { generateMap } from '../src/game/generation';
import { MazeWorld } from '../src/game/world';
import type { TowerKind } from '../src/game/config';

it('plays five waves with a mixed defense on the default seed', () => {
  const world = new MazeWorld(generateMap('LIME-019'));
  // A reproducible legal command sequence, also played through in the browser.
  const builds: readonly (readonly [number, TowerKind])[][] = [
    [[180, 'long'], [127, 'freeze'], [164, 'short'], [212, 'dual'], [203, 'long']],
    [[204, 'long']],
    [[179, 'long'], [151, 'dual']],
    [[184, 'long'], [211, 'dual']],
    [[202, 'long'], [173, 'dual']],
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
