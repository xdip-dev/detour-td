import type { TowerKind } from '../game/config';

/** Bumped whenever an event or property changes meaning, so reports can tell versions apart. */
export const SCHEMA_VERSION = 1;

export type Environment = 'production' | 'development';

type PerTower<P extends string> = { readonly [K in TowerKind as `${P}_${K}`]: number };

/** Carried by every game event. Tier and wave start at 1; between waves they name the last wave played. */
export interface GameContext {
  readonly schema_version: typeof SCHEMA_VERSION;
  readonly game_version: string;
  readonly environment: Environment;
  readonly game_id: string;
  readonly seed: string;
  readonly tier: number;
  readonly wave: number;
  readonly waves_per_tier: number;
}

/** The defense as it stands, read at the start and at the end of every wave. */
export type DefenseState = {
  readonly lives: number;
  readonly gold: number;
  /** Route length in cells, as the game displays it. */
  readonly path_length: number;
  /** Walls only: towers and ruins excluded. */
  readonly wall_count: number;
  readonly tower_limit: number;
} & PerTower<'tower_count'>;

export type WaveReport = DefenseState & PerTower<'damage'> & {
  readonly result: 'cleared' | 'defeat';
  readonly kills: number;
  readonly exits: number;
  readonly lives_gained: number;
  readonly lives_lost: number;
  readonly gold_spent: number;
  readonly gold_refunded: number;
  readonly prep_ms: number;
  readonly combat_ms: number;
};

export interface GameReport {
  /** Over every palier played. */
  readonly completed_waves: number;
  readonly total_damage: number;
  readonly lives: number;
  readonly gold: number;
  /** Visible real time since the first launch, pauses deducted. */
  readonly duration_ms: number;
}

export type PreviousResult = 'defeat' | 'abandoned' | 'tier_cleared';

export interface Relaunch {
  readonly previous_game_id: string;
  readonly same_seed: boolean;
}

export interface GameEvents {
  readonly game_started: Partial<Relaunch>;
  readonly wave_started: DefenseState & { readonly prep_ms: number };
  readonly wave_completed: WaveReport;
  readonly tier_completed: { readonly completed_waves: number; readonly lives: number; readonly gold: number };
  readonly game_over: GameReport;
  readonly game_abandoned: GameReport & { readonly phase: 'preparation' | 'wave'; readonly reason: 'restart' | 'generate' };
  readonly game_restarted: Relaunch & { readonly previous_result: PreviousResult };
}

export type GameEventName = keyof GameEvents;

/** What leaves the game: an event name and its full set of properties. */
export type AnalyticsEvent = {
  readonly [N in GameEventName]: { readonly name: N; readonly properties: GameContext & GameEvents[N] };
}[GameEventName];

export type AnalyticsSink = (event: AnalyticsEvent) => void;
