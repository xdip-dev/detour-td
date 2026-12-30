import { SIMULATION } from './config';
import type { MazeWorld } from './world';

/**
 * Plays the wave to its end with the usual fixed steps, so the result is the same as at any speed.
 * Gives up once `outOfTime`, checked after every simulated second: call it again to go on.
 * Returns the steps taken; those past the end of the wave change nothing.
 */
export function fastForward(world: MazeWorld, outOfTime: () => boolean): number {
  let ticks = 0;
  while (world.stats().phase === 'wave') {
    for (let i = 0; i < SIMULATION.tickRate; i++) world.step();
    ticks += SIMULATION.tickRate;
    if (outOfTime()) break;
  }
  return ticks;
}
