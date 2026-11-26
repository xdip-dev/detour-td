export const MAP_SIZE = { width: 24, height: 18 };
export const GENERATOR_VERSION = 2;
export const DEFAULT_SEED = 'LIME-019';
export const MAP_CHECKPOINTS = { minCount: 3, maxCount: 6, minDistance: 3 } as const;

export const GAME = { startingLives: 10, escapeDamage: 1 } as const;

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
  short: { damage: 3, range: 1.5, shotsPerSecond: 1.5 },
  freeze: { damage: 1, range: 3, targets: 1, shotsPerSecond: 1, slowFraction: 0.35, slowSeconds: 2 },
  dual: { damage: 3, range: 4, targets: 2, shotsPerSecond: 1 },
  long: { damage: 1, range: 8, targets: 1, shotsPerSecond: 3 },
} as const;

export type TowerKind = keyof typeof TOWERS;

export const MONSTERS = {
  heavy: { hp: 35, cellsPerSecond: 1.2 },
  standard: { hp: 12, cellsPerSecond: 2 },
  fast: { hp: 8, cellsPerSecond: 3.5 },
} as const;

export type MonsterKind = keyof typeof MONSTERS;

export interface WaveGroup {
  readonly monster: MonsterKind;
  readonly count: number;
  readonly startTick: number;
  readonly intervalTicks: number;
}
export interface Wave { readonly groups: readonly WaveGroup[] }
export interface Spawn { readonly monster: MonsterKind; readonly tick: number }

// Equal-time spawns use group order. All timing is in fixed simulation ticks.
export function waveSchedule(wave: Wave): Spawn[] {
  return wave.groups.flatMap(group => Array.from({ length: group.count }, (_, i) => ({
    monster: group.monster, tick: group.startTick + i * group.intervalTicks,
  }))).sort((a, b) => a.tick - b.tick);
}
export const WAVES: readonly Wave[] = [
  { groups: [{ monster: 'standard', count: 8, startTick: 0, intervalTicks: 36 }] },
  { groups: [{ monster: 'fast', count: 12, startTick: 0, intervalTicks: 24 }] },
  { groups: [{ monster: 'heavy', count: 10, startTick: 0, intervalTicks: 45 }] },
  { groups: [{ monster: 'standard', count: 24, startTick: 0, intervalTicks: 9 }] },
  { groups: [
    { monster: 'standard', count: 12, startTick: 0, intervalTicks: 36 },
    { monster: 'fast', count: 12, startTick: 12, intervalTicks: 36 },
    { monster: 'heavy', count: 12, startTick: 24, intervalTicks: 36 },
  ] },
];
