import type { TowerKind } from '../game/config';

/** Bumped whenever an event or property changes meaning, so reports can tell versions apart. */
export const SCHEMA_VERSION = 4;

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
  /** Route length of the map before anything is built, to compare maps. */
  readonly natural_path_length: number;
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
  readonly wall_limit: number;
  /** Share of their health the route wears off monsters: 0.3 for 30%, and 0 until it is bought. */
  readonly route_wear: number;
  readonly rocks_broken: number;
} & PerTower<'tower_count'> & PerTower<'damage_level'> & PerTower<'speed_level'>;

export type WaveReport = DefenseState & PerTower<'damage'> & {
  /** Health the route wore off during the wave. */
  readonly damage_route: number;
  readonly result: 'cleared' | 'defeat';
  readonly kills: number;
  readonly exits: number;
  readonly lives_gained: number;
  readonly lives_lost: number;
  readonly gold_spent: number;
  readonly gold_refunded: number;
  readonly prep_ms: number;
  readonly combat_ms: number;
  readonly combat_speed: ReportedSpeed;
};

/** The multiplier, or `instant` for a wave played out at once. */
export type ReportedSpeed = number | 'instant';

export interface GameReport {
  /** Over every palier played. */
  readonly completed_waves: number;
  /** Towers and route together, rounded like every damage sent. */
  readonly total_damage: number;
  readonly lives: number;
  readonly gold: number;
  /** Visible real time since the first launch, over every visit, pauses deducted. */
  readonly duration_ms: number;
}

export type PreviousResult = 'defeat' | 'abandoned' | 'tier_cleared';

export interface Relaunch {
  readonly previous_game_id: string;
  readonly same_seed: boolean;
}

export interface GameEvents {
  readonly game_started: Partial<Relaunch>;
  /** `combat_speed` is the speed at launch; on `wave_completed`, the one in use at the end. */
  readonly wave_started: DefenseState & { readonly prep_ms: number; readonly combat_speed: ReportedSpeed };
  readonly wave_completed: WaveReport;
  readonly tier_completed: { readonly completed_waves: number; readonly lives: number; readonly gold: number };
  readonly game_over: GameReport;
  /** On `generate`, the run stays saved on its seed: `game_resumed` may follow. */
  readonly game_abandoned: GameReport & { readonly phase: 'preparation' | 'wave'; readonly reason: 'restart' | 'generate' };
  /** The page is closing or reloading with a game under way: `game_resumed` may follow, or more events if the browser restores the page. */
  readonly game_left: GameReport & { readonly phase: 'preparation' | 'wave' | 'victory' };
  /** The player took the saved run up again: the same game goes on, on the figures it was left with. */
  readonly game_resumed: GameReport & { readonly phase: 'preparation' | 'wave' | 'victory' };
  readonly game_restarted: Relaunch & { readonly previous_result: PreviousResult };
}

export type GameEventName = keyof GameEvents;

/** What leaves the game: an event name and its full set of properties. */
export type AnalyticsEvent = {
  readonly [N in GameEventName]: { readonly name: N; readonly properties: GameContext & GameEvents[N] };
}[GameEventName];

export type AnalyticsSink = (event: AnalyticsEvent) => void;
