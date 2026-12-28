import { SPECIES, TOWERS } from '../src/game/config';
import type { SpeciesId } from '../src/game/config';
import type { MazeWorld } from '../src/game/world';

const VOLLEY = Object.values(TOWERS).reduce((sum, { damage }) => sum + damage, 0);

/** A monster without any trait: it walks, every tower hurts it, and it outlives one shot of each. */
export const PLAIN = (Object.keys(SPECIES) as SpeciesId[]).find(id =>
  SPECIES[id].archetype === 'walker' && (SPECIES[id].armor ?? 0) === 0 && SPECIES[id].hp > VOLLEY)!;

/**
 * Steps until `done`, and fails if that never comes. Time stops with the wave: a bare `while` would
 * hang the whole suite without a word on a setting its scenario did not foresee.
 */
export function stepUntil(world: MazeWorld, done: () => boolean, limit = 30_000): void {
  for (let i = 0; i < limit; i++) {
    if (done()) return;
    world.step();
  }
  throw new Error(`The scenario never got there in ${limit} ticks.`);
}
