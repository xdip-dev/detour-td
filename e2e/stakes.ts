import { ECONOMY as REAL_ECONOMY, GAME as REAL_GAME } from '../src/game/config';
import type { Wave } from '../src/game/config';

// Takes the place of the game's configuration during the playthrough: gold for the tower and a
// first wave nobody can lose, so that no change of balance ever breaks it.
export * from '../src/game/config';

export const GAME = { ...REAL_GAME, startingLives: 1000 };
export const ECONOMY = { ...REAL_ECONOMY, startingGold: REAL_ECONOMY.towerCost * 2 };

const LONE_MONSTER: Wave = { groups: [{ species: 'standard', count: 1, startTick: 0, intervalTicks: 0 }] };
export const WAVES: readonly Wave[] = [LONE_MONSTER, LONE_MONSTER];
