export const MAP_SIZE = { width: 24, height: 18 };
export const GENERATOR_VERSION = 2;
export const DEFAULT_SEED = 'LIME-019';
export const MAP_CHECKPOINTS = { minCount: 3, maxCount: 6, minDistance: 3 } as const;

// A kill returns the monster's lives and it respawns in place; an exit costs the same lives.
// Monsters without an explicit `lives` value are worth `defaultMonsterLives`.
// Each respawn multiplies the monster's maximum health by `respawnHpGrowth`, so farming
// the same monster for lives gets harder every time.
export const GAME = { startingLives: 20, defaultMonsterLives: 1, respawnHpGrowth: 1.4 } as const;

export const SIMULATION = { tickRate: 30 } as const;

export const ECONOMY = {
  startingGold: 30,
  waveReward: 25,
  towerCost: 10,
  // Selling returns the full base price; upgrades are never refunded.
  towerRefundRate: 1,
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
  long: { damage: 5, range: 5, targets: 1, shotsPerSecond: 1 },
} as const;

export type TowerKind = keyof typeof TOWERS;

/** Structures standing on the map at once. Moving one does not count against the limit. */
export const LIMITS = { walls: 15, towers: 5 } as const;

// Each tower has two independent upgrade tracks with no cap. The n-th level (from 0) costs
// ceil(baseCost × costGrowth^n). Damage stays an integer for now.
export const UPGRADES = { baseCost: 8, costGrowth: 1.5, damagePerLevel: 1, speedPerLevel: 0.2 } as const;

export type UpgradeTrack = 'damage' | 'speed';
export type TowerLevels = Readonly<Record<UpgradeTrack, number>>;

export function upgradeCost(level: number): number {
  return Math.ceil(UPGRADES.baseCost * UPGRADES.costGrowth ** level);
}

export interface TowerStats {
  readonly damage: number;
  readonly range: number;
  readonly shotsPerSecond: number;
  /** Absent for the explosion, which hits every enemy in range. */
  readonly targets?: number;
}

/** Effective stats of a tower after its upgrades, from its kind's base stats in TOWERS. */
export function towerStats(base: TowerStats, levels: TowerLevels): TowerStats {
  return {
    damage: base.damage + levels.damage * UPGRADES.damagePerLevel,
    range: base.range,
    shotsPerSecond: base.shotsPerSecond * (1 + levels.speed * UPGRADES.speedPerLevel),
    ...(base.targets === undefined ? {} : { targets: base.targets }),
  };
}

interface MonsterStats { readonly hp: number; readonly cellsPerSecond: number; readonly lives?: number }

export const MONSTERS = {
  heavy: { hp: 65, cellsPerSecond: 1.2 },
  standard: { hp: 25, cellsPerSecond: 2.2 },
  fast: { hp: 16, cellsPerSecond: 3.7 },
  // Brute: double the heavy's HP at standard speed. Boss: ten times the heavy's HP at heavy speed.
  brute: { hp: 120, cellsPerSecond: 2.2, lives: 3 },
  boss: { hp: 600, cellsPerSecond: 1.3, lives: 10 },
} as const satisfies Record<string, MonsterStats>;

export type MonsterKind = keyof typeof MONSTERS;

/** Lives returned by killing this monster, and lost when it exits. */
export function monsterLives(kind: MonsterKind): number {
  const stats: MonsterStats = MONSTERS[kind];
  return stats.lives ?? GAME.defaultMonsterLives;
}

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
  { groups: [{ monster: 'standard', count: 20, startTick: 0, intervalTicks: 15 }] },
  { groups: [
    { monster: 'standard', count: 12, startTick: 0, intervalTicks: 36 },
    { monster: 'fast', count: 12, startTick: 12, intervalTicks: 36 },
    { monster: 'heavy', count: 12, startTick: 24, intervalTicks: 36 },
  ] },
  { groups: [{ monster: 'brute', count: 3, startTick: 0, intervalTicks: 90 }] },
  { groups: [{ monster: 'boss', count: 1, startTick: 0, intervalTicks: 0 }] },
];
