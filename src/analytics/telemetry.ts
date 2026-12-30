import { SIMULATION, TOWERS } from '../game/config';
import type { TowerKind, UpgradeTrack } from '../game/config';
import type { MazeWorld } from '../game/world';
import { SCHEMA_VERSION } from './events';
import type { AnalyticsEvent, AnalyticsSink, DefenseState, Environment, GameContext, GameEventName, GameEvents, GameReport, PreviousResult, ReportedSpeed } from './events';

const TOWER_KINDS = Object.keys(TOWERS) as TowerKind[];
const UPGRADE_TRACKS: readonly UpgradeTrack[] = ['damage', 'speed'];

export interface TelemetryOptions {
  readonly sink: AnalyticsSink;
  /** Visible real time in milliseconds: it must stand still while the page is hidden. */
  readonly now: () => number;
  readonly newId: () => string;
  readonly gameVersion: string;
  readonly environment: Environment;
}

interface GameProgress {
  readonly id: string;
  /** Last wave launched: closing events between waves refer to it. */
  tier: number;
  wave: number;
  inWave: boolean;
  waveStartTick: number;
  /** The world's gold ledger when the current wave's preparation began. */
  spentBefore: number;
  refundedBefore: number;
}

/** A game runs from its first accepted launch until a defeat, an abandon or a replay. */
interface Game extends GameProgress {
  readonly world: MazeWorld;
  readonly seed: string;
  readonly startedAt: number;
  readonly pausedBefore: number;
  prepMs: number;
}

/** Kept with a saved run, so that a later visit goes on with its game instead of losing track of it. */
export interface RunTrace {
  /** Time spent on the preparation under way, or on the one before the wave being played. */
  readonly prepMs: number;
  /** Absent before the first launch, and for a run that began unmeasured. */
  readonly game?: GameProgress & { readonly durationMs: number };
}

/** The game a new launch would follow, kept across map changes until that launch. */
interface Previous {
  readonly id: string;
  readonly seed: string;
  readonly result: PreviousResult;
}

/**
 * Turns accepted commands and phase changes into game events. It reads the world but never
 * changes it, and knows nothing of the browser or the analytics provider. One instance lives
 * as long as the page, so a replay on a remounted map stays linked to the game before it.
 */
export class GameTelemetry {
  private game: Game | null = null;
  private previous: Previous | null = null;
  private world: MazeWorld | null = null;
  private prepStartedAt: number;
  private pausedTotal = 0;
  private pausedSince: number | null = null;
  private speed: ReportedSpeed = 1;

  constructor(private readonly options: TelemetryOptions) {
    this.prepStartedAt = options.now();
  }

  /** A map is on screen and ready to prepare. Repeated calls for the same world are ignored. */
  mapReady(world: MazeWorld): void {
    if (this.world === world) return;
    this.world = world;
    this.prepStartedAt = this.options.now();
  }

  /** What to save with the run, for `resumed` to go on from. */
  trace(world: MazeWorld): RunTrace {
    const game = this.game?.world === world ? this.game : null;
    const prepMs = game?.inWave ? game.prepMs : this.options.now() - this.prepStartedAt;
    if (!game) return { prepMs };
    const { id, tier, wave, inWave, waveStartTick, spentBefore, refundedBefore } = game;
    const durationMs = this.report(world).duration_ms;
    return { prepMs, game: { id, tier, wave, inWave, waveStartTick, spentBefore, refundedBefore, durationMs } };
  }

  /** Call when a saved run comes back, before its map is shown. The time spent away does not count. */
  resumed(world: MazeWorld, { prepMs, game }: RunTrace): void {
    const now = this.options.now();
    const { phase } = world.stats();
    this.world = world;
    this.prepStartedAt = now - prepMs;
    if (!game || phase === 'defeat') return;
    const { durationMs, ...progress } = game;
    this.game = { ...progress, world, seed: world.map.seed, prepMs, startedAt: now - durationMs, pausedBefore: this.pausedNow(now) };
    this.emit('game_resumed', { ...this.report(world), phase });
  }

  /** Call right after `start-wave` was accepted. */
  waveLaunched(world: MazeWorld): void {
    const now = this.options.now();
    const prepMs = Math.max(0, now - this.prepStartedAt);
    const stats = world.stats();
    let game = this.game?.world === world ? this.game : null;
    if (!game) {
      // A run started elsewhere for testing says nothing about real games.
      if (world.customStart) return;
      // Consent granted mid-run only covers the next fresh start.
      if (stats.tier !== 1 || stats.wave !== 1) return;
      game = {
        id: this.options.newId(), world, seed: world.map.seed, startedAt: now, pausedBefore: this.pausedNow(now),
        tier: stats.tier, wave: stats.wave, inWave: false, waveStartTick: 0, prepMs: 0,
        // A game starts on a new map or a reset run, whose gold ledger is back at zero:
        // the first preparation counts in full.
        spentBefore: 0, refundedBefore: 0,
      };
      this.game = game;
      const previous = this.previous;
      this.previous = null;
      if (previous) {
        const link = { previous_game_id: previous.id, same_seed: previous.seed === game.seed };
        this.emit('game_restarted', { ...link, previous_result: previous.result });
        this.emit('game_started', link);
      } else this.emit('game_started', {});
    }
    game.tier = stats.tier;
    game.wave = stats.wave;
    game.inWave = true;
    game.waveStartTick = world.ticks;
    game.prepMs = prepMs;
    this.emit('wave_started', { ...this.defense(world), prep_ms: prepMs, combat_speed: this.speed });
  }

  /** Call whenever the world may have moved on, typically after each published stats change. */
  observe(world: MazeWorld): void {
    const game = this.game;
    if (!game || game.world !== world || !game.inWave) return;
    const stats = world.stats();
    if (stats.phase === 'wave') return;
    game.inWave = false;
    const defeat = stats.phase === 'defeat';
    const towers = world.towerViews();
    const damage = Object.fromEntries(TOWER_KINDS.map(kind => [
      `damage_${kind}`,
      Math.round(towers.filter(tower => tower.kind === kind).reduce((sum, tower) => sum + tower.damageWave, 0)),
    ])) as Record<`damage_${TowerKind}`, number>;
    this.emit('wave_completed', {
      ...this.defense(world),
      ...damage,
      damage_route: Math.round(stats.routeDamageWave),
      result: defeat ? 'defeat' : 'cleared',
      kills: stats.waveTally.kills,
      exits: stats.waveTally.exits,
      lives_gained: stats.waveTally.livesGained,
      lives_lost: stats.waveTally.livesLost,
      gold_spent: stats.goldSpent - game.spentBefore,
      gold_refunded: stats.goldRefunded - game.refundedBefore,
      prep_ms: game.prepMs,
      combat_ms: Math.round((world.ticks - game.waveStartTick) * 1000 / SIMULATION.tickRate),
      combat_speed: this.speed,
    });
    game.spentBefore = stats.goldSpent;
    game.refundedBefore = stats.goldRefunded;
    if (defeat) {
      this.emit('game_over', this.report(world));
      this.end('defeat');
      return;
    }
    if (stats.phase === 'victory') {
      this.emit('tier_completed', { completed_waves: stats.completed, lives: stats.lives, gold: stats.gold });
    }
    this.prepStartedAt = this.options.now();
  }

  /** Call right after `next-tier` was accepted: the next palier's preparation begins. */
  tierContinued(): void {
    this.prepStartedAt = this.options.now();
  }

  /** Call before a reset (`restart`) or a new map (`generate`) is applied, while the counters still hold. */
  leaving(world: MazeWorld, reason: 'restart' | 'generate'): void {
    const game = this.game;
    if (game?.world === world) {
      const { phase } = world.stats();
      // A cleared palier ends the game without abandoning it; a defeat has already ended it.
      if (phase === 'victory') this.end('tier_cleared');
      else if (phase === 'preparation' || phase === 'wave') {
        this.emit('game_abandoned', { ...this.report(world), phase, reason });
        this.end('abandoned');
      }
    }
    if (reason === 'restart') this.prepStartedAt = this.options.now();
  }

  /** Call when the page is being closed or reloaded. The game stays open: the browser may restore the page. */
  pageLeft(): void {
    const world = this.game?.world;
    if (!world) return;
    const { phase } = world.stats();
    if (phase !== 'defeat') this.emit('game_left', { ...this.report(world), phase });
  }

  setSpeed(speed: ReportedSpeed): void {
    this.speed = speed;
  }

  setPaused(paused: boolean): void {
    const now = this.options.now();
    if (paused && this.pausedSince === null) this.pausedSince = now;
    else if (!paused && this.pausedSince !== null) {
      this.pausedTotal += now - this.pausedSince;
      this.pausedSince = null;
    }
  }

  private pausedNow(now: number): number {
    return this.pausedTotal + (this.pausedSince === null ? 0 : now - this.pausedSince);
  }

  private end(result: PreviousResult): void {
    const game = this.game!;
    this.previous = { id: game.id, seed: game.seed, result };
    this.game = null;
  }

  private defense(world: MazeWorld): DefenseState {
    const stats = world.stats();
    const towers = world.towerViews();
    const counts = Object.fromEntries(TOWER_KINDS.map(kind => [
      `tower_count_${kind}`, towers.filter(tower => tower.kind === kind).length,
    ])) as Record<`tower_count_${TowerKind}`, number>;
    const levels = Object.fromEntries(TOWER_KINDS.flatMap(kind => UPGRADE_TRACKS.map(track => [
      `${track}_level_${kind}`,
      towers.filter(tower => tower.kind === kind).reduce((sum, tower) => sum + tower.levels[track], 0),
    ]))) as Record<`${UpgradeTrack}_level_${TowerKind}`, number>;
    return {
      lives: stats.lives,
      gold: stats.gold,
      path_length: world.navigation.distance,
      wall_count: world.structureCounts.walls,
      tower_limit: stats.towerLimit,
      wall_limit: stats.wallLimit,
      // Four decimals: enough for any route, without the noise of binary fractions.
      route_wear: stats.routeWear ? Math.round(world.routeWearShare * 10_000) / 10_000 : 0,
      rocks_broken: world.rocksBroken,
      ...counts,
      ...levels,
    };
  }

  private report(world: MazeWorld): GameReport {
    const game = this.game!;
    const stats = world.stats();
    const now = this.options.now();
    return {
      completed_waves: stats.completed,
      total_damage: Math.round(stats.damage),
      lives: stats.lives,
      gold: stats.gold,
      duration_ms: Math.max(0, Math.round(now - game.startedAt - (this.pausedNow(now) - game.pausedBefore))),
    };
  }

  private emit<N extends GameEventName>(name: N, properties: GameEvents[N]): void {
    const game = this.game!;
    const context: GameContext = {
      schema_version: SCHEMA_VERSION,
      game_version: this.options.gameVersion,
      environment: this.options.environment,
      game_id: game.id,
      seed: game.seed,
      tier: game.tier,
      wave: game.wave,
      waves_per_tier: game.world.wavesPerTier,
      natural_path_length: game.world.naturalDistance,
    };
    try {
      this.options.sink({ name, properties: { ...context, ...properties } } as AnalyticsEvent);
    } catch {
      // Analytics must never interrupt the game.
    }
  }
}
