export const MAP_SIZE = { width: 24, height: 18 };
export const GENERATOR_VERSION = 1;
export const DEFAULT_SEED = 'LIME-018';

export const SIMULATION = {
  tickRate: 30,
  cellsPerSecond: 6.5,
  batchSize: 5,
  spawnIntervalTicks: 12,
  maxEnemies: 50,
} as const;
