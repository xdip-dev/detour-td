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
export const TIERS = { hpGrowth: 2 } as const;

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

// Damage, health and armor share one scale: a basic shot deals tens, a basic monster has hundreds.
// Keep all three on it, so a value can be tuned by a few percent and stay an integer.
export const TOWERS = {
  short: { damage: 30, range: 1.5, shotsPerSecond: 1 },
  // Throws a snowball at one enemy in range; it bursts there and hits everything within `splash`.
  freeze: { damage: 20, range: 3, splash: 2, shotsPerSecond: 1, slowFraction: 0.35, slowSeconds: 2 },
  dual: { damage: 30, range: 4, targets: 2, shotsPerSecond: 1 },
  long: { damage: 60, range: 6, targets: 1, shotsPerSecond: 0.75 },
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
export const UPGRADES = { baseCost: 8, costGrowth: 1.5, damagePerLevel: 10, speedPerLevel: 0.2 } as const;

export type UpgradeTrack = 'damage' | 'speed';
export type TowerLevels = Readonly<Record<UpgradeTrack, number>>;

export function upgradeCost(level: number): number {
  return Math.ceil(UPGRADES.baseCost * UPGRADES.costGrowth ** level);
}

export interface TowerStats {
  readonly damage: number;
  readonly range: number;
  readonly shotsPerSecond: number;
  /** Absent for the explosion and the freeze, which hit every enemy in their area. */
  readonly targets?: number;
  /** Radius of the burst around the enemy aimed at; without it, the shot reaches as far as `range`. */
  readonly splash?: number;
}

/** Effective stats of a tower after its upgrades, from its kind's base stats in TOWERS. */
export function towerStats(base: TowerStats, levels: TowerLevels): TowerStats {
  return {
    damage: base.damage + levels.damage * UPGRADES.damagePerLevel,
    range: base.range,
    shotsPerSecond: base.shotsPerSecond * (1 + levels.speed * UPGRADES.speedPerLevel),
    ...(base.targets === undefined ? {} : { targets: base.targets }),
    ...(base.splash === undefined ? {} : { splash: base.splash }),
  };
}

/**
 * How a monster behaves. Each archetype is a `Monster` class in monster.ts, so adding one
 * here does not compile until its class exists.
 */
export type ArchetypeId =
  // Follows the maze from spawn to exit at a constant speed and takes every hit.
  | 'walker'
  // Gains speed on every straight cell and loses it all on a turn.
  | 'charger'
  // Jumps ahead along its route after surviving a hit that hurt it.
  | 'blinker';

// A charger leaves at its species' speed, then gains `speedPerCell` at each cell centre it
// crosses without turning, up to `maxCellsPerSecond`. Speed modifiers multiply the whole curve.
export const CHARGE = { speedPerCell: 0.5, maxCellsPerSecond: 5 } as const;

// A blinker jumps up to `cells` along its route, stopping at its next checkpoint. The cooldown
// runs from the hit that triggers the jump.
export const BLINK = { cells: 3, cooldownSeconds: 4 } as const;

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
  heavy: { archetype: 'walker', hp: 650, cellsPerSecond: 1.2 },
  standard: { archetype: 'walker', hp: 250, cellsPerSecond: 2.2 },
  fast: { archetype: 'walker', hp: 160, cellsPerSecond: 3.7 },
  // Tank: a little less health than the heavy, a little faster, and armored.
  tank: { archetype: 'walker', hp: 450, cellsPerSecond: 1.5, armor: 20 },
  brute: { archetype: 'walker', hp: 1200, cellsPerSecond: 2.2, lives: 3 },
  boss: { archetype: 'walker', hp: 6000, cellsPerSecond: 1.3, lives: 10 },
  charger: { archetype: 'charger', hp: 300, cellsPerSecond: 1.5 },
  blinker: { archetype: 'blinker', hp: 300, cellsPerSecond: 1.8 },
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
  armored: { power: 10, effect: power => ({ armor: power }) },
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

export interface WaveGroup {
  /** One species, or a sequence repeated until the group has spawned `count` monsters. */
  readonly species: SpeciesId | readonly SpeciesId[];
  readonly modifiers?: readonly ModifierRef[];
  readonly count: number;
  readonly startTick: number;
  readonly intervalTicks: number;
}
export interface Wave { readonly groups: readonly WaveGroup[] }
export interface Spawn extends MonsterSpec { readonly tick: number }

/** The monsters of a group in spawn order. */
function groupSpecs({ species, modifiers, count }: WaveGroup): MonsterSpec[] {
  const sequence = typeof species === 'string' ? [species] : species;
  return Array.from({ length: count }, (_, i) => ({
    species: sequence[i % sequence.length],
    ...(modifiers === undefined ? {} : { modifiers }),
  }));
}

// Equal-time spawns use group order. All timing is in fixed simulation ticks.
export function waveSchedule(wave: Wave): Spawn[] {
  return wave.groups.flatMap(group => groupSpecs(group).map((spec, i) => ({
    ...spec,
    tick: group.startTick + i * group.intervalTicks,
  }))).sort((a, b) => a.tick - b.tick);
}

export interface RosterEntry extends MonsterSpec { readonly count: number }

/** What a wave is made of: one entry per species carrying the same modifiers, in group order. */
export function waveRoster(wave: Wave): RosterEntry[] {
  const roster = new Map<string, RosterEntry>();
  for (const spec of wave.groups.flatMap(groupSpecs)) {
    const traits = (spec.modifiers ?? []).map(ref => typeof ref === 'string' ? [ref, MODIFIERS[ref].power] : ref);
    const key = [spec.species, ...traits.map(trait => trait.join(':')).sort()].join(' ');
    roster.set(key, { ...spec, count: (roster.get(key)?.count ?? 0) + 1 });
  }
  return [...roster.values()];
}

// Test waves: when not empty, they replace the game's waves under `npm run dev` only.
// The production build and the tests always ignore them.
const DEV_WAVES: readonly Wave[] = [
  // { groups: [{ species: 'charger', count: 8, startTick: 0, intervalTicks: 36 }] },
  // { groups: [{ species: 'blinker', count: 8, startTick: 0, intervalTicks: 36 }] },
];

// The real waves, played in production.
const GAME_WAVES: readonly Wave[] = [
  { groups: [{ species: 'standard', count: 8, startTick: 0, intervalTicks: 36 }] },
  { groups: [{ species: 'fast', count: 12, startTick: 0, intervalTicks: 24 }] },
  // The new monster opens waves 3 and 4, alone until the next spawn.
  { groups: [{ species: ['charger', 'heavy', 'heavy'], count: 10, startTick: 0, intervalTicks: 45 }] },
  { groups: [{ species: ['blinker', 'tank', 'tank', 'tank'], count: 8, startTick: 0, intervalTicks: 45 }] },
  { groups: [{ species: 'standard',modifiers:['elite',"armored"], count: 8, startTick: 0, intervalTicks: 30 }] },
  { groups: [
    { species: 'standard', count: 8, startTick: 36, intervalTicks: 36 },
    { species: ['fast', 'charger'], count: 8, startTick: 24, intervalTicks: 36 },
    { species: ['heavy', 'blinker'], count: 8, startTick: 12, intervalTicks: 36 },
    { species: 'tank', count: 8, startTick: 0, intervalTicks: 45 }
  ] },
  { groups: [{ species: 'heavy',modifiers:['elite',"armored"], count: 3, startTick: 0, intervalTicks: 70 }] },
  { groups: [{ species: 'boss', count: 1, startTick: 0, intervalTicks: 0 }] },
];

// MODE rather than DEV, which is also true under Vitest.
export const WAVES: readonly Wave[] =
  import.meta.env.MODE === 'development' && DEV_WAVES.length > 0 ? DEV_WAVES : GAME_WAVES;
