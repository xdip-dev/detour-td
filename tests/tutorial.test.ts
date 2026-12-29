import { describe, expect, it } from 'vitest';
import { GAME, TUTORIAL } from '../src/game/config';
import { tutorialTowerCell, tutorialWorld, wallChoices } from '../src/game/tutorial';
import type { MazeWorld } from '../src/game/world';
import { stepUntil } from './helpers';

/** The level once its tower is placed, as the player gets it before choosing a wall. */
function withTower(): MazeWorld {
  const world = tutorialWorld();
  expect(world.dispatch({ type: 'place', cell: tutorialTowerCell(world), tower: TUTORIAL.tower.kind })).toBe('ok');
  return world;
}

function play(world: MazeWorld) {
  expect(world.dispatch({ type: 'start-wave' })).toBe(true);
  stepUntil(world, () => world.stats().phase !== 'wave');
  return world.stats();
}

// Every message of the tutorial is a promise about what happens on screen.
describe('tutorial', () => {
  it('earns no life when the tower is alone', () => {
    expect(play(withTower()).lives).toBeLessThanOrEqual(GAME.startingLives);
  });

  it('gets the monster killed twice, then out, whichever of the offered cells takes the wall', () => {
    const { detour } = wallChoices(withTower());
    expect(detour).not.toEqual([]);
    for (const cell of detour) {
      const world = withTower();
      expect(world.dispatch({ type: 'place', cell })).toBe('ok');
      expect(world.navigation.distance).toBeGreaterThan(world.naturalDistance);
      // +2 −1 = +1 life: the first kill pays for the exit, the second is the gain.
      expect([cell, play(world)]).toEqual([cell, expect.objectContaining({ killed: 2, finished: 1, lives: GAME.startingLives + GAME.defaultMonsterLives })]);
    }
  });

  it('shows cells where the way cannot be closed', () => {
    const world = withTower();
    const { blocked } = wallChoices(world);
    expect(blocked).not.toEqual([]);
    for (const cell of blocked) expect([cell, world.preview('place', cell)]).toEqual([cell, 'route']);
  });
});
