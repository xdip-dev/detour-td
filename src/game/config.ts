export const MAP_SIZE = { width: 24, height: 18 };
export const GENERATOR_VERSION = 1;
export const DEFAULT_SEED = 'LIME-019';

export const SIMULATION = { tickRate: 30 } as const;

export const ECONOMY = {
  startingGold: 50,
  waveReward: 10,
  killReward: 1,
  towerCost: 10,
  towerRefundRate: 0.75,
  wallCost: 1,
  wallRefund: 1,
  rockRemovalCost: 20,
} as const;

export function calculateTowerRefund(cost: number, rate: number): number {
  return Math.ceil(cost * rate);
}

export const TOWER_REFUND = calculateTowerRefund(ECONOMY.towerCost, ECONOMY.towerRefundRate);

export const TOWERS = {
  short: { damage: 5, range: 2, targets: 1, shotsPerSecond: 1.5 },
  dual: { damage: 3, range: 4, targets: 2, shotsPerSecond: 1 },
  long: { damage: 1, range: 8, targets: 1, shotsPerSecond: 3 },
} as const;

export type TowerKind = keyof typeof TOWERS;

export const MONSTERS = {
  heavy: { hp: 20, cellsPerSecond: 3 },
  standard: { hp: 10, cellsPerSecond: 6 },
  fast: { hp: 5, cellsPerSecond: 12 },
} as const;

export type MonsterKind = keyof typeof MONSTERS;

export interface Wave {
  readonly monster: MonsterKind;
  readonly count: number;
  readonly spacing: number; // Tiles traveled between spawns.
}

export const WAVES: readonly Wave[] = [
  { monster: 'heavy', count: 6, spacing: 2 },
  { monster: 'standard', count: 10, spacing: 1 },
  { monster: 'fast', count: 8, spacing: 10 },
];
