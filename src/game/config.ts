export const MAP_SIZE = { width: 24, height: 18 };
export const DEFAULT_SEED = 'LIME-019';
export const MAP_CHECKPOINTS = { minCount: 3, maxCount: 6, minDistance: 3 } as const;
// Ruins are scattered in clusters: `clustersPerCell` × map area clusters, each a random walk of
// minClusterSize to maxClusterSize steps. Clusters may overlap, and routes between waypoints are
// carved out afterwards. More ruins means fewer walls needed to close a passage.
export const MAP_RUINS = { clustersPerCell: 0.095, minClusterSize: 2, maxClusterSize: 6 } as const;

// A kill returns the monster's lives and it respawns in place; an exit costs the same lives.
// Monsters without an explicit `lives` value are worth `defaultMonsterLives`.
// Each respawn multiplies the monster's maximum health by `respawnHpGrowth`, so farming
// the same monster for lives gets harder every time.
export const GAME = { startingLives: 20, defaultMonsterLives: 1, respawnHpGrowth: 1.4 } as const;

export const SIMULATION = { tickRate: 30 } as const;

// Paliers: once every wave is cleared, the run may go on to the next palier, which plays the
// same waves in the same order with tougher monsters. There is no last palier. On palier n
// (from 1), every monster starts with its health × hpGrowth^(n − 1), compounded like respawns.
export const TIERS = { hpGrowth: 1.33 } as const;

/** Health factor of every monster on a palier: 1 on the first, × `hpGrowth` on each next one. */
export function tierHpFactor(tier: number): number {
  return TIERS.hpGrowth ** (tier - 1);
}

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
  short: { damage: 3, range: 1.5, shotsPerSecond: 1 },
  freeze: { damage: 2, range: 3, targets: 1, shotsPerSecond: 1, slowFraction: 0.35, slowSeconds: 2 },
  dual: { damage: 3, range: 4, targets: 2, shotsPerSecond: 1 },
  long: { damage: 6, range: 6, targets: 1, shotsPerSecond: 1 },
} as const;

export type TowerKind = keyof typeof TOWERS;

/**
 * Structures standing on the map at once. Moving one does not count against the limit.
 * Tower slots bought in the shop raise the tower limit for the rest of the run.
 */
export const LIMITS = { walls: 15, towers: 5 } as const;

// Items bought in the shop between waves (rock demolition is priced in ECONOMY, without
// stock). Each palier restocks an item to `stock`: what was not bought is not carried over.
export const SHOP = {
  // +1 to the tower limit.
  towerSlot: { cost: 80, stock: 1 },
} as const;

export type ShopItem = keyof typeof SHOP;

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

/**
 * How a monster behaves. Each archetype is a `Monster` class in monster.ts, so adding one
 * here does not compile until its class exists.
 */
export type ArchetypeId =
  // Follows the maze from spawn to exit and takes every hit: the only behavior so far.
  | 'walker';

/** A body on a behavior: the base stats of a monster before any modifier. */
export interface MonsterSpecies {
  readonly archetype: ArchetypeId;
  readonly hp: number;
  readonly cellsPerSecond: number;
  /** Lives returned by a kill and lost on an exit; `GAME.defaultMonsterLives` when absent. */
  readonly lives?: number;
  /** Damage removed from every hit, which never drops below zero; 0 when absent. */
  readonly armor?: number;
}

// Keys are inferred from the table, values share one type: a field set on one species
// only stays readable on all of them (as undefined), so adding one breaks no caller.
const speciesTable = {
  heavy: { archetype: 'walker', hp: 65, cellsPerSecond: 1.2 },
  standard: { archetype: 'walker', hp: 25, cellsPerSecond: 2.2 },
  fast: { archetype: 'walker', hp: 16, cellsPerSecond: 3.7 },
  // Tank: a little less health than the heavy, a little faster, and armored.
  tank: { archetype: 'walker', hp: 45, cellsPerSecond: 1.5, armor: 2 },
  brute: { archetype: 'walker', hp: 120, cellsPerSecond: 2.2, lives: 3 },
  boss: { archetype: 'walker', hp: 600, cellsPerSecond: 1.3, lives: 10 },
} satisfies Record<string, MonsterSpecies>;

export type SpeciesId = keyof typeof speciesTable;
export const SPECIES: Readonly<Record<SpeciesId, MonsterSpecies>> = speciesTable;

/** What a modifier does to a monster's stats. Factors multiply, additions add. */
export interface StatChange {
  readonly hpFactor?: number;
  readonly speedFactor?: number;
  readonly armor?: number;
  readonly lives?: number;
}

/**
 * A trait any species can carry, at a chosen power. Changes are combined by multiplying
 * factors and adding additions, so the order of a monster's modifiers never matters.
 */
export interface MonsterModifier {
  /** Power used when a spec names the modifier without one. */
  readonly power: number;
  /** The change at a given power. */
  readonly effect: (power: number) => StatChange;
}

const modifierTable = {
  // Elite: health × power, and 2 more lives whatever the power.
  elite: { power: 3, effect: power => ({ hpFactor: power, lives: 2 }) },
  armored: { power: 1, effect: power => ({ armor: power }) },
  swift: { power: 1.3, effect: power => ({ speedFactor: power }) },
} satisfies Record<string, MonsterModifier>;

export type ModifierId = keyof typeof modifierTable;
export const MODIFIERS: Readonly<Record<ModifierId, MonsterModifier>> = modifierTable;

/** A modifier at its default power, or `[id, power]` to choose one: `['elite', 4]`. */
export type ModifierRef = ModifierId | readonly [ModifierId, number];

/** What to create: a species and the modifiers applied to it. */
export interface MonsterSpec {
  readonly species: SpeciesId;
  readonly modifiers?: readonly ModifierRef[];
}

export interface WaveGroup extends MonsterSpec {
  readonly count: number;
  readonly startTick: number;
  readonly intervalTicks: number;
}
export interface Wave { readonly groups: readonly WaveGroup[] }
export interface Spawn extends MonsterSpec { readonly tick: number }

// Equal-time spawns use group order. All timing is in fixed simulation ticks.
export function waveSchedule(wave: Wave): Spawn[] {
  return wave.groups.flatMap(group => Array.from({ length: group.count }, (_, i) => ({
    species: group.species,
    ...(group.modifiers === undefined ? {} : { modifiers: group.modifiers }),
    tick: group.startTick + i * group.intervalTicks,
  }))).sort((a, b) => a.tick - b.tick);
}
export const WAVES: readonly Wave[] = [
  { groups: [{ species: 'standard', count: 8, startTick: 0, intervalTicks: 36 }] },
  { groups: [{ species: 'fast', count: 12, startTick: 0, intervalTicks: 24 }] },
  { groups: [{ species: 'heavy', count: 10, startTick: 0, intervalTicks: 45 }] },
  { groups: [{ species: 'tank', count: 8, startTick: 0, intervalTicks: 45 }] },
  { groups: [{ species: 'standard',modifiers:['elite',"armored"], count: 10, startTick: 0, intervalTicks: 15 }] },
  { groups: [
    { species: 'standard', count: 8, startTick: 36, intervalTicks: 36 },
    { species: 'fast', count: 8, startTick: 24, intervalTicks: 36 },
    { species: 'heavy', count: 8, startTick: 12, intervalTicks: 36 },
    { species: 'tank', count: 8, startTick: 0, intervalTicks: 45 }
  ] },
  { groups: [{ species: 'heavy',modifiers:['elite',"armored"], count: 3, startTick: 0, intervalTicks: 70 }] },
  { groups: [{ species: 'boss', count: 1, startTick: 0, intervalTicks: 0 }] },
];
