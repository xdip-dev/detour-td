import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent, KeyboardEvent } from 'react';
import { telemetry } from '../analytics';
import { cellPoint } from '../game/grid';
import { DEFAULT_SEED, ECONOMY, GAME, SHOP, tierHpFactor, TOWERS, TOWER_REFUND, towerStats, upgradeCost, UPGRADES, WAVES, waveReward, waveSchedule } from '../game/config';
import type { ShopItem, TowerKind, UpgradeTrack } from '../game/config';
import { dailySeed, generateMap } from '../game/generation';
import { replayRun, saveRun } from '../game/save';
import type { SavedRun } from '../game/save';
import { MazeWorld } from '../game/world';
import type { EditResult, RunStats, StructureView } from '../game/world';
import { CellNote } from './CellNote';
import { signed } from './i18n/format';
import type { Texts } from './i18n/fr';
import { LocaleSwitch, useTexts } from './i18n/LocaleProvider';
import { Icon } from './Icon';
import { Privacy } from './Privacy';
import { Logo } from './Logo';
import { MazeBoard } from './MazeBoard';
import { announcedMonsters, MonsterIcon, WaveAnnouncement, WaveDescription } from './monsters';
import { MARKER_SPRITES, RUIN_SPRITES, towerSpriteUrl, WALL_SPRITE } from '../rendering/structureSprites';
import { devStart } from './devStart';
import { forgetRun, readRun, writeRun } from './savedRuns';
import { forgetSeen, markSeen, seenLessons } from './seen';
import type { Lesson } from './seen';
import { dueTip } from './tips';
import { Tutorial } from './Tutorial';
import type { BuildTool, CombatSpeed } from '../rendering/mazeScene';

function TerrainIcon({ type }: { type: 'wall' | 'ruin' }) {
  return <img className="terrain-icon" src={type === 'wall' ? WALL_SPRITE : RUIN_SPRITES[0]} alt="" draggable={false} />;
}

function TowerIcon({ kind }: { kind: TowerKind }) {
  return <img className="tower-icon" src={towerSpriteUrl(kind)} alt="" draggable={false} />;
}

const SPEEDS: readonly CombatSpeed[] = [1, 5, 10, 'instant'];

const SEED_LIMIT = 60;
const TOWER_KINDS: readonly TowerKind[] = ['long', 'dual', 'freeze', 'short'];
const TOOL_TABS = ['construction', 'shop'] as const;
type ToolTab = typeof TOOL_TABS[number];

/** A message keeps its recipe rather than its wording, so it follows a change of language. */
interface Status {
  readonly text: (t: Texts) => string;
  readonly invalid: boolean;
  /** Announces a launched wave; the wave's summary takes its place once the wave is over. */
  readonly launch?: boolean;
}

const DEFAULT_STATUS: Status = { text: (t) => t.defaultHint, invalid: false };

/** What a click just did, said on its cell. The status line says it in full, further from the eyes. */
interface EditNote {
  readonly cell: number;
  readonly tone: 'good' | 'warn' | 'bad';
  readonly text: (t: Texts) => string;
  /** The answer is in the construction panel, which then draws the eye. */
  readonly needsTool?: boolean;
}

/** Waves cleared on the palier being played; every palier plays all of WAVES. */
function tierCompleted(stats: RunStats): number {
  return stats.completed - (stats.tier - 1) * WAVES.length;
}

/** The wave to play next, or the one being played; the last one once the palier is cleared. */
function currentWave({ phase, wave }: Pick<RunStats, 'phase' | 'wave'>): number {
  return phase === 'preparation' ? Math.min(wave + 1, WAVES.length) : wave;
}

function editFeedback(t: Texts, result: Exclude<EditResult, 'ok'>, { wallLimit, towerLimit }: { wallLimit: number; towerLimit: number }): string {
  return result === 'limit' ? t.limitReached(wallLimit, towerLimit) : t.editFeedback[result];
}

/** A refusal always gets a word on its cell, an accepted edit only when it changes the route. */
function editNote(cell: number, result: EditResult, change: number, limits: { wallLimit: number; towerLimit: number }): EditNote | undefined {
  if (result === 'ok') return change === 0 ? undefined : { cell, tone: change > 0 ? 'good' : 'warn', text: (t) => t.cellRouteChange(change) };
  const brief = (t: Texts): Partial<Record<EditResult, string>> => t.refusedCell;
  return { cell, tone: 'bad', text: (t) => brief(t)[result] ?? editFeedback(t, result, limits) };
}

type ConstructionTool = Exclude<BuildTool, 'break-rock' | 'move'>;

function seedLink(seed: string): URL {
  const url = new URL(window.location.href);
  url.searchParams.set('seed', seed);
  return url;
}

interface Session {
  readonly seed: string;
  readonly serial: number;
  /** A saved run to go on with, instead of starting a new one on the seed. */
  readonly resumed?: MazeWorld;
}

function initialSession(): Session {
  const params = new URL(window.location.href).searchParams;
  return { seed: params.get('seed')?.trim().slice(0, SEED_LIMIT) || DEFAULT_SEED, serial: 0 };
}

/** Test shortcut under `npm run dev` only; it stays in the URL, so another seed keeps the same start. */
function urlStart() {
  if (import.meta.env.MODE !== 'development') return undefined;
  return devStart(new URL(window.location.href).searchParams, WAVES.length);
}

/** In the URL, plays the tutorial again and forgets the tips already seen, as on a first visit. */
const TUTORIAL_PARAM = 'tuto';

export function App() {
  const [session, setSession] = useState(initialSession);
  const [tutorial, setTutorial] = useState(() => new URL(window.location.href).searchParams.has(TUTORIAL_PARAM) || !seenLessons().has('tutorial'));

  // Here rather than in the run's screen, which a replay of the tutorial takes down for a while.
  useEffect(() => {
    const leave = () => telemetry?.pageLeft();
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, []);

  function generate(seed: string) {
    window.history.replaceState(null, '', seedLink(seed));
    setSession((previous) => ({ seed, serial: previous.serial + 1 }));
  }

  function resume(world?: MazeWorld) {
    setSession((previous) => ({ ...previous, serial: previous.serial + 1, resumed: world }));
  }

  function leaveTutorial() {
    const url = new URL(window.location.href);
    if (url.searchParams.has(TUTORIAL_PARAM)) {
      forgetSeen();
      // Off the address: it now names the map on screen, ready to be shared.
      url.searchParams.delete(TUTORIAL_PARAM);
      window.history.replaceState(null, '', url);
    }
    markSeen('tutorial');
    setTutorial(false);
  }

  if (tutorial) return <Tutorial onLeave={leaveTutorial} />;
  return <Workbench key={session.serial} seed={session.seed} resumed={session.resumed} onGenerate={generate} onResume={resume}
    onTutorial={(world) => {
      resume(world);
      setTutorial(true);
    }} />;
}

interface WorkbenchProps {
  seed: string;
  resumed?: MazeWorld;
  onGenerate: (seed: string) => void;
  onResume: (world: MazeWorld) => void;
  /** Leaves for the tutorial, with the run to come back to once something was played. */
  onTutorial: (world?: MazeWorld) => void;
}

function Workbench({ seed, resumed, onGenerate, onResume, onTutorial }: WorkbenchProps) {
  const t = useTexts();
  const [world] = useState(() => resumed ?? new MazeWorld(generateMap(seed), WAVES, urlStart()));
  // The run left on this seed, until the player resumes it or starts over: nothing can be built meanwhile.
  const [saved, setSaved] = useState(() => resumed || world.customStart ? undefined : readRun(seed));
  const [draft, setDraft] = useState(seed);
  const [toolTab, setToolTab] = useState<ToolTab>('construction');
  const [constructionTool, setConstructionTool] = useState<ConstructionTool>('select');
  const [rockToolSelected, setRockToolSelected] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [moving, setMoving] = useState(false);
  const [showRoute, setShowRoute] = useState(true);
  // A run resumed in the middle of a wave waits for the player.
  const [paused, setPaused] = useState(() => world.stats().phase === 'wave');
  const [speed, setSpeed] = useState<CombatSpeed>(1);
  const [stats, setStats] = useState(() => world.stats());
  const [status, setStatus] = useState<Status>(() => saved ? { text: (t) => t.buildHints.savedRun, invalid: false }
    : !resumed ? DEFAULT_STATUS
    : stats.phase === 'wave' ? { text: (t) => t.savedRun.resumedPaused, invalid: false, launch: true }
    : { text: (t) => t.savedRun.resumed, invalid: false });
  const [note, setNote] = useState<EditNote & { readonly serial: number }>();
  const [seen, setSeen] = useState(seenLessons);
  const baseDistance = world.naturalDistance;
  const distance = world.navigation.distance;
  const { map } = world;
  const waveInProgress = stats.phase === 'wave';
  const locked = stats.phase !== 'preparation' || saved !== undefined;
  const tierCleared = stats.phase === 'victory';
  const ended = tierCleared || stats.phase === 'defeat';
  const nextWave = WAVES[stats.wave];
  const announced = stats.phase === 'preparation' && announcedMonsters(stats.wave).length > 0;
  // Nothing can be built during a wave: every click then inspects, and the tool comes back with the preparation.
  const tool: BuildTool = locked ? 'select' : moving ? 'move' : toolTab === 'construction' ? constructionTool : rockToolSelected ? 'break-rock' : 'select';
  const inspected = selected === null ? undefined : world.structureAt(selected);
  const counts = world.structureCounts;
  const nothingBuilt = counts.walls + counts.towers === 0;
  const tip = saved ? undefined : dueTip(world, seen);
  const publishStats = useCallback((next: RunStats) => {
    telemetry?.observe(world);
    setStats(next);
  }, [world]);

  // The map is not ready to prepare while a saved run is offered over it.
  useEffect(() => {
    if (!saved) telemetry?.mapReady(world);
  }, [world, saved]);
  useEffect(() => telemetry?.setPaused(paused), [paused]);
  useEffect(() => telemetry?.setSpeed(speed), [speed]);
  // `instant` only lasts one wave: left on by mistake, it would play the next one out unseen.
  useEffect(() => {
    if (!waveInProgress) setSpeed((current) => current === 'instant' ? 10 : current);
  }, [waveInProgress]);

  // Saved after every accepted command and wave, then wherever a wave stands when the page goes away.
  // Until something is played, the previous save stays. A defeat ends the run, and its save with it.
  const played = world.commands.length;
  const save = useCallback(() => {
    if (world.customStart || world.commands.length === 0) return;
    if (world.stats().phase === 'defeat') forgetRun(seed);
    else writeRun(seed, { ...saveRun(world), trace: telemetry?.trace(world) });
  }, [world, seed]);
  useEffect(save, [save, played, stats.phase]);
  useEffect(() => {
    document.addEventListener('visibilitychange', save);
    window.addEventListener('pagehide', save);
    return () => {
      document.removeEventListener('visibilitychange', save);
      window.removeEventListener('pagehide', save);
    };
  }, [save]);

  // Escape steps back: cancel a move, then drop the active tool, then clear the inspection.
  useEffect(() => {
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (moving) setMoving(false);
      else if (tool !== 'select') {
        setConstructionTool('select');
        setRockToolSelected(false);
      } else setSelected(null);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [moving, tool]);

  const undo = useCallback(() => {
    const before = world.navigation.distance;
    if (!world.dispatch({ type: 'undo' })) return;
    const change = world.navigation.distance - before;
    setStats(world.stats());
    setMoving(false);
    setNote(undefined);
    setSelected((cell) => cell !== null && world.structureAt(cell) ? cell : null);
    setStatus({
      text: (t) => change === 0 ? t.undone : `${t.undone} ${t.routeChange(change)}`,
      invalid: false,
    });
  }, [world]);

  useEffect(() => {
    function onKey(event: globalThis.KeyboardEvent) {
      // `key` follows the keyboard layout, unlike `code`: Z is elsewhere on AZERTY.
      if (event.key.toLowerCase() !== 'z' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
      // Typing a seed keeps the browser's own undo, and a dialog hides the board.
      if (event.target instanceof HTMLInputElement || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      undo();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo]);

  /** Followed, or shown for long enough: this will not be explained again. */
  function learn(lesson: Lesson) {
    if (seen.has(lesson)) return;
    markSeen(lesson);
    setSeen(new Set(seen).add(lesson));
  }

  function say(next: EditNote | undefined) {
    setNote((previous) => next && { ...next, serial: (previous?.serial ?? 0) + 1 });
  }

  function inspect(cell: number | null) {
    setSelected(cell);
    setMoving(false);
    if (cell !== null && world.towerAt(cell)) learn('upgrade');
  }

  /** The run waits, saved and frozen as it is, until the player comes back to it. */
  function openTutorial() {
    save();
    telemetry?.setPaused(true);
    onTutorial(played > 0 ? world : undefined);
  }

  /** The run stays saved on its seed, up to this very moment. */
  function leaveFor(next: string) {
    save();
    telemetry?.leaving(world, 'generate');
    onGenerate(next);
  }

  function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (waveInProgress) return;
    const value = draft.trim();
    if (!value) {
      setStatus({ text: (t) => t.seedMissing, invalid: true });
      return;
    }
    leaveFor(value);
  }

  function randomSeed() {
    if (waveInProgress) return;
    const [value] = crypto.getRandomValues(new Uint32Array(1));
    leaveFor(`LAB-${value.toString(36).toUpperCase().padStart(7, '0')}`);
  }

  function loadDailySeed() {
    if (waveInProgress) return;
    leaveFor(dailySeed(new Date()));
  }

  async function copySeed() {
    const link = seedLink(seed);
    // Keep the shareable link in the address bar even if clipboard access is denied.
    window.history.replaceState(null, '', link);
    try {
      await navigator.clipboard.writeText(link.href);
      setStatus({ text: (t) => t.linkCopied, invalid: false });
    } catch {
      setStatus({ text: (t) => t.linkInAddressBar, invalid: false });
    }
  }

  function selectToolTab(tab: ToolTab) {
    if (tab === 'shop') learn('shop');
    setToolTab(tab);
    setRockToolSelected(false);
    setMoving(false);
  }

  function chooseConstructionTool(next: ConstructionTool) {
    setConstructionTool(next);
    setMoving(false);
  }

  function upgrade(track: UpgradeTrack) {
    if (selected === null) return;
    const result = world.dispatch({ type: 'upgrade', cell: selected, track });
    if (result === 'ok') setStats(world.stats());
    const structure = world.structureAt(selected);
    const level = structure?.type === 'tower' ? structure.levels[track] : 0;
    setStatus({
      text: (t) => result === 'ok' ? t.upgraded(track, level) : editFeedback(t, result, stats),
      invalid: result !== 'ok',
    });
  }

  function startMove() {
    if (selected === null || locked) return;
    setMoving(!moving);
    if (!moving) setStatus({ text: (t) => t.chooseDestination, invalid: false });
  }

  function handleToolTabKey(event: KeyboardEvent<HTMLDivElement>) {
    let next: ToolTab;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight': next = toolTab === 'construction' ? 'shop' : 'construction'; break;
      case 'Home': next = 'construction'; break;
      case 'End': next = 'shop'; break;
      default: return;
    }
    event.preventDefault();
    selectToolTab(next);
    event.currentTarget.querySelector<HTMLButtonElement>(`#${next}-tab`)?.focus();
  }

  function edit(mode: BuildTool, cell: number) {
    // Clicking a tower opens it, even with something else to build in hand.
    const building = mode !== 'move' && mode !== 'remove' && mode !== 'break-rock';
    if (mode === 'select' || (building && world.towerAt(cell))) {
      // The tutorial hands over the tower, the game does not: until something is built, say what to take first.
      if (!locked && nothingBuilt && !world.structureAt(cell)) {
        say({ cell, tone: 'warn', text: (t) => t.takeToolFirst, needsTool: true });
        setStatus({ text: (t) => t.takeToolFirst, invalid: false });
        // On a phone the towers start below the screen: bring the first one up, the board staying above it.
        document.querySelector('.tower-option')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
      inspect(world.structureAt(cell) ? cell : null);
      return;
    }
    const before = world.navigation.distance;
    let action: keyof Texts['edited'];
    let result: EditResult;
    if (mode === 'move') {
      if (selected === null) return;
      action = world.towerAt(selected) ? 'towerMoved' : 'wallMoved';
      result = world.dispatch({ type: 'move', from: selected, to: cell });
      if (result === 'ok') {
        setSelected(cell);
        setMoving(false);
      }
    } else if (mode === 'remove') {
      action = world.towerAt(cell) ? 'towerRemoved' : 'wallRemoved';
      result = world.dispatch({ type: mode, cell });
    } else if (mode === 'break-rock') {
      action = 'ruinDemolished';
      result = world.dispatch({ type: mode, cell });
    } else {
      action = mode === 'place' ? 'wallPlaced' : 'towerPlaced';
      result = world.dispatch({ type: 'place', cell, tower: mode === 'place' ? undefined : mode });
    }
    if (result === 'ok') {
      setStats(world.stats());
      if (mode === 'break-rock') setRockToolSelected(false);
      if (mode === 'remove' && cell === selected) {
        setSelected(null);
        setMoving(false);
      }
    }
    const change = world.navigation.distance - before;
    setStatus({
      text: (t) => result === 'ok'
        ? change === 0 ? t.edited[action] : `${t.edited[action]} ${t.routeChange(change)}`
        : editFeedback(t, result, stats),
      invalid: result !== 'ok',
    });
    say(editNote(cell, result, change, stats));
  }

  function buy(item: ShopItem) {
    const result = world.dispatch({ type: 'buy', item });
    const next = world.stats();
    if (result === 'ok') setStats(next);
    const share = world.routeWearShare;
    const bought: Record<ShopItem, (t: Texts) => string> = {
      towerSlot: (t) => t.slotBought(next.towerLimit),
      wallPack: (t) => t.packBought(next.wallLimit),
      routeWear: (t) => share > 0 ? t.routeWearBought(share) : t.routeWearInvite,
    };
    setStatus({
      text: (t) => result === 'ok' ? bought[item](t) : editFeedback(t, result, next),
      invalid: result !== 'ok',
    });
  }

  function resume(run: MazeWorld) {
    if (saved?.trace) telemetry?.resumed(run, saved.trace);
    onResume(run);
  }

  function continueTier() {
    if (!world.dispatch({ type: 'next-tier' })) return;
    telemetry?.tierContinued();
    const next = world.stats();
    setStats(next);
    setSelected(null);
    setMoving(false);
    setPaused(false);
    setStatus({
      text: (t) => t.tierStarted(next.tier, tierHpFactor(next.tier), waveReward(next.tier)),
      invalid: false,
    });
  }

  function launchWave() {
    if (!nextWave || !world.dispatch({ type: 'start-wave' })) return;
    // Consent may have created the telemetry after the speed was chosen.
    telemetry?.setSpeed(speed);
    telemetry?.waveLaunched(world);
    if (tip) learn(tip.id);
    setStats(world.stats());
    setMoving(false);
    setPaused(false);
    setStatus({
      text: (t) => t.waveLaunched(stats.wave + 1, waveSchedule(nextWave).length),
      invalid: false,
      launch: true,
    });
  }

  function restartWaves() {
    telemetry?.leaving(world, 'restart');
    world.dispatch({ type: 'restart-waves' });
    if (!world.customStart) forgetRun(seed);
    setStats(world.stats());
    setNote(undefined);
    setSelected(null);
    setMoving(false);
    setPaused(false);
    setStatus({ text: (t) => t.runRestarted, invalid: false });
  }

  const phaseLabel = stats.phase === 'preparation' ? t.phases.preparation : stats.phase === 'wave' ? paused ? t.phases.paused : t.phases.wave : tierCleared ? t.phases.tierCleared : t.phases.defeat;
  const hpFactor = tierHpFactor(stats.tier);
  const selectedPoint = inspected && selected !== null ? cellPoint(map, selected) : null;

  return (
    <div className="app-shell">
      <header className="top-bar">
        <Logo />
        <form className="seed-form" onSubmit={generate} aria-label={t.mapGeneration}>
          <label htmlFor="seed">Seed</label>
          <input disabled={waveInProgress} id="seed" type="text" value={draft} maxLength={SEED_LIMIT} spellCheck={false} autoComplete="off" onChange={(event) => setDraft(event.target.value)} />
          <button type="button" className="icon-btn" onClick={randomSeed} disabled={waveInProgress} title={t.randomSeed} aria-label={t.randomSeed}><Icon name="random" /><span className="btn-label">{t.randomSeedShort}</span></button>
          <button type="button" className="icon-btn" onClick={loadDailySeed} disabled={waveInProgress} title={t.dailySeed} aria-label={t.dailySeed}><Icon name="daily" /><span className="btn-label">{t.dailySeedShort}</span></button>
          <button type="button" className="icon-btn" onClick={copySeed} title={t.copyMapLink} aria-label={t.copyMapLink}><Icon name="link" /><span className="btn-label">{t.copyMapLinkShort}</span></button>
          <button className="secondary generate" type="submit" disabled={waveInProgress}>{t.generate}</button>
        </form>
        <LocaleSwitch />
        <button type="button" className="icon-btn help" onClick={openTutorial} title={t.tutorial.replay} aria-label={t.tutorial.replay}>?</button>
      </header>

      <main className="workbench" style={{ '--map-ratio': map.width / map.height } as CSSProperties}>
      <section className="board-panel" aria-labelledby="map-title">
        <h2 id="map-title" className="sr-only">{t.mapTitle(map.width, map.height)}</h2>
        <div className="command-bar">
          <div className="session-hud" aria-live="polite">
            <span className={`phase-chip phase-${stats.phase}${paused && waveInProgress ? ' is-paused' : ''}`}>{phaseLabel}</span>
            <span className="hud-stat tier" title={t.monsterHpFactor(hpFactor)}><Icon name="crown" /> {t.tier} <b>{stats.tier}</b>
              {stats.tier > 1 && <small>{t.hpFactor(hpFactor)}</small>}</span>
            <span className="hud-stat lives"><Icon name="heart" /><b>{stats.lives}</b> {t.hudLives(stats.lives)}</span>
            <span className="hud-stat gold"><Icon name="coin" /><b>{stats.gold}</b> {t.hudGold}</span>
            <span className="hud-stat waves"><Icon name="flag" /><b>{currentWave(stats)}</b>/{WAVES.length} {t.hudWaves}</span>
            {waveInProgress
              ? <span className="hud-stat"><MonsterIcon species="standard" /><b>{stats.active + stats.waiting}</b> {t.hudRemaining}</span>
              : nextWave && !ended && <span className="hud-stat"><MonsterIcon species="standard" /><b>{waveSchedule(nextWave).length}</b> {t.hudUpcoming}</span>}
          </div>
          <div className="wave-controls">
            <StatsDialog world={world} wave={stats.wave} waveInProgress={waveInProgress}
              onSelect={inspect} />
            <WaveMenu stats={stats} waveInProgress={waveInProgress} />
            <div className="speed-controls" role="group" aria-label={t.combatSpeed}>
              {SPEEDS.map(value => <button key={value} type="button" aria-pressed={speed === value} onClick={() => setSpeed(value)}
                title={value === 'instant' ? t.instantSpeed : undefined} aria-label={value === 'instant' ? t.instantSpeed : undefined}>{value === 'instant' ? '>>' : `×${value}`}</button>)}
            </div>
            <button type="button" className="icon-btn pause" onClick={() => setPaused(!paused)} disabled={!waveInProgress}
              title={paused ? t.resume : t.pause} aria-label={paused ? t.resume : t.pause}>
              <Icon name={paused ? 'play' : 'pause'} />
            </button>
            <button type="button" className="primary launch" onClick={tierCleared ? continueTier : launchWave} disabled={!tierCleared && (locked || !nextWave)}>
              <Icon name="play" size={16} />
              {tierCleared ? t.continueTier(stats.tier + 1) : ended ? t.runOver : waveInProgress ? t.waveRunning : nextWave ? t.launchWave(stats.wave + 1) : t.wavesDone}
            </button>
          </div>
        </div>
        <p className="sr-only" id="grid-instructions">{t.gridInstructions}</p>
        <div className="board-stage">
          <MazeBoard speed={speed} locked={locked} world={world} tool={tool} selected={inspected ? selected : null} showRoute={showRoute} paused={paused} onEdit={edit} onStats={publishStats} />
          {note && <div aria-hidden="true">
            <CellNote key={note.serial} grid={map} cell={note.cell} tone={note.tone} onFaded={() => setNote(undefined)}>{note.text(t)}</CellNote>
          </div>}
          {tip?.id === 'upgrade' && <CellNote grid={map} cell={tip.cell} tone="tip">
            <span role="status">{t.tips.upgrade(waveReward(stats.tier))}</span>
            <CloseTip onClose={() => learn('upgrade')} />
          </CellNote>}
          {selectedPoint && !moving && <Inspector world={world} structure={inspected} cell={selected} locked={locked} moving={moving} wave={stats.wave} waveInProgress={waveInProgress}
            anchor={{ x: selectedPoint.x, y: selectedPoint.y, width: map.width, height: map.height }}
            onClose={() => { setSelected(null); setMoving(false); }}
            onUpgrade={upgrade} onMove={startMove} onSell={() => selected !== null && edit('remove', selected)} />}
          {saved && <SavedRunPanel seed={seed} run={saved} onResume={resume}
            onNewRun={() => {
              setSaved(undefined);
              setStatus(DEFAULT_STATUS);
            }}
            onRefused={() => {
              forgetRun(seed);
              setSaved(undefined);
              setStatus({ text: (t) => t.savedRun.refused, invalid: true });
            }} />}
          {ended && <section className="result-panel" aria-label={tierCleared ? t.tierReport(stats.tier) : t.finalReport}>
            <h2><img className="terrain-icon" src={tierCleared ? MARKER_SPRITES.checkpoint : MARKER_SPRITES.exit} alt="" />{tierCleared ? t.tierClearedTitle(stats.tier) : t.phases.defeat}</h2>
            <dl className="result-stats">
              <div><dt>{t.tier}</dt><dd>{stats.tier}{stats.tier > 1 && <small> ({t.hpFactor(hpFactor)})</small>}</dd></div>
              <div><dt>{t.wavesDone}</dt><dd>{tierCompleted(stats)} / {WAVES.length}{stats.tier > 1 && <small> {t.completedOverall(stats.completed)}</small>}</dd></div>
              <div><dt>{t.livesLeft}</dt><dd>{stats.lives}</dd></div>
              <div><dt>{t.livesBalance}</dt><dd>{signed(stats.livesGained - stats.livesLost)} <small>(+{stats.livesGained} / −{stats.livesLost})</small></dd></div>
              <div><dt>{t.kills}</dt><dd>{stats.killed}</dd></div>
              <div><dt>{t.usefulDamage}</dt><dd>{Math.round(stats.damage)}</dd></div>
            </dl>
            {tierCleared && <p className="result-note">
              {t.nextTierNote(stats.tier + 1, tierHpFactor(stats.tier + 1), waveReward(stats.tier + 1))}
            </p>}
            <div className="result-actions">
              {tierCleared && <button type="button" className="primary" onClick={continueTier}>{t.continueTier(stats.tier + 1)}</button>}
              <button type="button" className={tierCleared ? 'secondary' : 'primary'} onClick={restartWaves}>{t.replaySameSeed}</button>
            </div>
          </section>}
        </div>
        <div className="board-footer">
          <div className={`feedback${status.invalid ? ' invalid' : ''}`} role="status">
            <Icon name="hint" size={16} /><span>{status.launch && stats.phase !== 'wave'
              ? `${t.waveSummary(stats.wave, stats.waveTally.kills, stats.waveTally.exits, stats.waveTally.livesGained - stats.waveTally.livesLost)} ${tierCleared ? t.afterTier(stats.tier) : ended ? t.afterRun : t.afterWave}`
              : status.text(t)}</span>
          </div>
          <button type="button" className="secondary undo" onClick={undo} disabled={!world.canUndo} title={t.undoTitle}>
            <Icon name="undo" size={15} /> {t.undo}
          </button>
          <button type="button" className="route-toggle" aria-pressed={showRoute} onClick={() => setShowRoute(!showRoute)}>
            <Icon name="route" size={16} /> {t.route} <span className="switch-indicator" />
          </button>
          <button type="button" className="secondary restart-waves" onClick={restartWaves} disabled={saved !== undefined} title={t.resetTitle}>
            <Icon name="restart" size={15} /> {waveInProgress ? t.restart : t.replaySeed}
          </button>
        </div>
        <ul className="legend" aria-label={t.legend}>
          <li><img className="terrain-icon" src={MARKER_SPRITES.spawn} alt="" /> {t.legendItems.spawn}</li>
          <li><span className="legend-check"><img className="terrain-icon" src={MARKER_SPRITES.checkpoint} alt="" />1</span> {t.legendItems.checkpoint}</li>
          <li><img className="terrain-icon" src={MARKER_SPRITES.exit} alt="" /> {t.legendItems.exit}</li>
          <li><TerrainIcon type="ruin" /> {t.ruin}</li>
          <li><TerrainIcon type="wall" /> {t.wall}</li>
          <li><TowerIcon kind="dual" /> {t.tower}</li>
          <li><MonsterIcon species="standard" /> {t.legendItems.monster}</li>
          <li><Icon name="crown" /> {t.legendItems.elite}</li>
          <li><MonsterIcon species="boss" /> {t.legendItems.boss}</li>
          <Privacy />
        </ul>
      </section>

      <div className="side-column">
      {announced && <WaveAnnouncement wave={stats.wave} tier={stats.tier} />}
      <aside className="build-rail" aria-label={t.construction}>
        <section className="tool-panel">
          <div className="panel-heading">
            <div className="action-tabs" role="tablist" aria-label={t.mazeTools} onKeyDown={handleToolTabKey}>
              {TOOL_TABS.map((id) => (
                <button key={id} id={`${id}-tab`} type="button" role="tab" tabIndex={toolTab === id ? 0 : -1}
                  className={tip?.id === id ? 'is-suggested' : undefined}
                  aria-selected={toolTab === id} aria-controls={`${id}-panel`} onClick={() => selectToolTab(id)}>
                  {t.toolTabs[id]}
                </button>
              ))}
            </div>
            <output className="gold-balance" aria-label={t.goldAvailable}><Icon name="coin" />{stats.gold}</output>
          </div>
          {tip?.id === 'shop' ? <div className="shop-tip">
            <span role="status">{t.tips.shop(SHOP.wallPack.walls)}</span>
            <CloseTip onClose={() => learn('shop')} />
          </div>
          : <p className="panel-hint" role="status">{saved ? t.buildHints.savedRun : locked ? tierCleared ? t.buildHints.tierCleared : ended ? t.buildHints.ended : t.buildHints.wave : t.buildHints.preparation}</p>}
          <div id="construction-panel" className={note?.needsTool ? 'is-suggested' : undefined} role="tabpanel" aria-labelledby="construction-tab" hidden={toolTab !== 'construction'}>
            <div className="tool-picker" role="group" aria-label={t.constructionTool}>
              <button type="button" className="select-tool" aria-pressed={tool === 'select'} onClick={() => chooseConstructionTool('select')}>
                <Icon name="cursor" /> {t.selection} <kbd>{t.escapeKey}</kbd>
              </button>
              <button type="button" disabled={locked} aria-pressed={tool === 'place'} onClick={() => chooseConstructionTool('place')}>
                <TerrainIcon type="wall" /> {t.wall} <span className="build-cost">{t.gold(ECONOMY.wallCost)}</span>
              </button>
              <button type="button" disabled={locked} aria-pressed={tool === 'remove'} onClick={() => chooseConstructionTool('remove')}><Icon name="remove" size={16} /> {t.remove}</button>
            </div>
            <p className="structure-counts">
              <span className={counts.walls >= stats.wallLimit ? 'full' : undefined}>{t.walls} <b>{counts.walls} / {stats.wallLimit}</b></span>
              <span className={counts.towers >= stats.towerLimit ? 'full' : undefined}>{t.towersCount} <b>{counts.towers} / {stats.towerLimit}</b></span>
            </p>
            <div className="tower-picker" role="group" aria-label={t.towerType}>
              {TOWER_KINDS.map((kind) => {
                const tower = TOWERS[kind];
                return (
                  <button className={`tower-option tower-${kind}`} key={kind} type="button" disabled={locked} aria-pressed={tool === kind}
                    onClick={() => chooseConstructionTool(kind)}>
                    <TowerIcon kind={kind} />
                    <span className="tower-copy">
                      <strong>{t.towers[kind]}<span className="build-cost"><Icon name="coin" size={14} />{t.gold(ECONOMY.towerCost)}</span></strong>
                      <small>
                        {t.towerSummary(tower.range, tower.damage, 'targets' in tower ? tower.targets : undefined, tower.shotsPerSecond)}
                      </small>
                      {kind === 'freeze' && <small>{t.freezeEffect(TOWERS.freeze.slowFraction, TOWERS.freeze.slowSeconds)}</small>}
                      {'splash' in tower ? <small>{t.splashEffect(tower.splash)}</small> : !('targets' in tower) && <small>{t.blastEffect}</small>}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="panel-hint">{t.toolHelp(ECONOMY.wallRefund, TOWER_REFUND)}</p>
          </div>
          <div id="shop-panel" role="tabpanel" aria-labelledby="shop-tab" hidden={toolTab !== 'shop'}>
            <div className="shop-list" role="group" aria-label={t.shopItems}>
              <button className="secondary shop-action" type="button" disabled={locked} aria-pressed={rockToolSelected}
                onClick={() => setRockToolSelected(!rockToolSelected)}>
                <TerrainIcon type="ruin" />
                <span className="shop-copy">
                  <strong>{t.demolishRuin}</strong>
                  <small>{t.demolishRuinHelp}</small>
                </span>
                <span className="build-cost">{t.gold(ECONOMY.rockRemovalCost)}</span>
              </button>
              <button className="secondary shop-action" type="button" disabled={locked || world.previewBuy('towerSlot') !== 'ok'} onClick={() => buy('towerSlot')}>
                <span className="shop-copy">
                  <strong>{t.towerSlot}</strong>
                  <small>{t.towerLimit} {stats.towerLimit}{stats.shopStock.towerSlot > 0 && ` → ${stats.towerLimit + 1}`}</small>
                  <small className={stats.shopStock.towerSlot === 0 ? 'sold-out' : undefined}>
                    {stats.shopStock.towerSlot === 0 ? t.soldOut : t.stock(stats.shopStock.towerSlot, SHOP.towerSlot.stock)}
                  </small>
                </span>
                <span className="build-cost">{t.gold(SHOP.towerSlot.cost)}</span>
              </button>
              <button className="secondary shop-action" type="button" disabled={locked || world.previewBuy('wallPack') !== 'ok'} onClick={() => buy('wallPack')}>
                <span className="shop-copy">
                  <strong>{t.wallPack(SHOP.wallPack.walls)}</strong>
                  <small>{t.wallLimit} {stats.wallLimit}{stats.shopStock.wallPack > 0 && ` → ${stats.wallLimit + SHOP.wallPack.walls}`}</small>
                  <small className={stats.shopStock.wallPack === 0 ? 'sold-out' : undefined}>
                    {stats.shopStock.wallPack === 0 ? t.soldOut : t.stock(stats.shopStock.wallPack, SHOP.wallPack.stock)}
                  </small>
                </span>
                <span className="build-cost">{t.gold(SHOP.wallPack.cost)}</span>
              </button>
              <button className="secondary shop-action" type="button" disabled={locked || world.previewBuy('routeWear') !== 'ok'} onClick={() => buy('routeWear')}>
                <span className="shop-copy">
                  <strong>{t.routeWear}</strong>
                  <small>{t.routeWearRule(SHOP.routeWear.hpSharePerAddedCell)}</small>
                  <small className="route-wear-state">
                    {world.routeWearShare === 0 ? t.routeWearInvite : stats.routeWear ? t.routeWearActive(world.routeWearShare) : t.routeWearEstimate(world.routeWearShare)}
                  </small>
                </span>
                <span className="build-cost">{stats.routeWear ? t.bought : t.gold(SHOP.routeWear.cost)}</span>
              </button>
            </div>
            <p className="panel-hint">{rockToolSelected ? t.pickRuin : t.shopHelp(SHOP.towerSlot.stock, SHOP.wallPack.stock)}</p>
          </div>
          <div className="route-stat"><Icon name="route" /><span>{t.routeLength}</span><strong>{distance} <small>{t.cells}</small></strong>
            {distance !== baseDistance && <span className="route-delta">{distance > baseDistance ? '+' : ''}{distance - baseDistance}</span>}
          </div>
        </section>
      </aside>
      </div>
      </main>
    </div>
  );
}

function CloseTip({ onClose }: { onClose: () => void }) {
  const t = useTexts();
  return (
    <button type="button" className="inspector-close" onClick={onClose} aria-label={t.tips.close} title={t.tips.close}>
      <Icon name="close" size={12} />
    </button>
  );
}

/** Longest the page stands still while a saved run is played again. */
const REPLAY_SLICE_MS = 50;
/** A run that comes back sooner shows no progress bar, which would only flash. */
const REPLAY_BAR_DELAY_MS = 300;

/** Offers the run left on this seed, over the board like the results of a run. */
function SavedRunPanel({ seed, run, onResume, onNewRun, onRefused }: {
  seed: string;
  run: SavedRun;
  onResume: (world: MazeWorld) => void;
  onNewRun: () => void;
  onRefused: () => void;
}) {
  const t = useTexts();
  const [loading, setLoading] = useState(false);
  /** Share of the run played again, once it takes long enough to tell. */
  const [progress, setProgress] = useState<number>();
  const { phase, tier, lives, gold } = run.progress;
  const phaseLabel = phase === 'wave' ? t.phases.wave : phase === 'victory' ? t.phases.tierCleared : t.phases.preparation;

  useEffect(() => {
    if (!loading) return;
    const replay = replayRun(generateMap(seed), run);
    const startedAt = performance.now();
    // Slice by slice, so that the page keeps drawing and answering in between.
    function play() {
      const sliceStart = performance.now();
      let step = replay.next();
      while (!step.done && performance.now() - sliceStart < REPLAY_SLICE_MS) step = replay.next();
      if (!step.done) {
        if (performance.now() - startedAt > REPLAY_BAR_DELAY_MS) setProgress(step.value);
        timer = setTimeout(play);
      } else if (step.value) onResume(step.value);
      else onRefused();
    }
    let timer = setTimeout(play);
    return () => clearTimeout(timer);
  }, [loading]);

  return (
    <section className="result-panel" aria-labelledby="saved-run-title">
      <h2 id="saved-run-title">{t.savedRun.title}</h2>
      <dl className="result-stats">
        <div><dt>{t.tier}</dt><dd>{tier}</dd></div>
        <div><dt>{t.savedRun.wave}</dt><dd>{currentWave(run.progress)} / {WAVES.length} <small>({phaseLabel})</small></dd></div>
        <div><dt>{t.livesLeft}</dt><dd>{lives}</dd></div>
        <div><dt>{t.goldAvailable}</dt><dd>{gold}</dd></div>
      </dl>
      <p className="result-note">{t.savedRun.note}</p>
      <div className="result-actions">
        <button type="button" className="primary" disabled={loading} autoFocus onClick={() => setLoading(true)}>
          {loading ? t.savedRun.loading : t.savedRun.resume}
        </button>
        {progress === undefined
          ? <button type="button" className="secondary" disabled={loading} onClick={onNewRun}>{t.savedRun.newRun}</button>
          : <div className="share-bar" role="progressbar" aria-label={t.savedRun.loading} aria-valuenow={Math.round(progress * 100)}>
            <span style={{ width: `${progress * 100}%` }} />
          </div>}
      </div>
    </section>
  );
}

/** A toggle panel that closes on Escape (before the board's own Escape handling) or a click outside. */
function useDropdown() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    root.current?.querySelector<HTMLButtonElement>('.wave-menu-toggle')?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      close();
    }
    document.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, close]);

  return { open, setOpen, close, root };
}

function StatsDialog({ world, wave, waveInProgress, onSelect }: { world: MazeWorld; wave: number; waveInProgress: boolean; onSelect: (cell: number) => void }) {
  const t = useTexts();
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  const towers = world.towerViews().sort((a, b) => b.damageTotal - a.damageTotal || b.damageWave - a.damageWave);
  // The route has its own line once it wears monsters down, and counts in the shares.
  const { routeWear, routeDamageWave, routeDamageTotal } = world.stats();
  const total = towers.reduce((sum, tower) => sum + tower.damageTotal, routeDamageTotal);
  const waveTotal = towers.reduce((sum, tower) => sum + tower.damageWave, routeDamageWave);
  const waveLabel = wave === 0 ? t.lastWave : waveInProgress ? t.waveNameRunning(wave) : t.waveName(wave);
  const amount = (value: number) => t.number(Math.round(value));
  const share = (value: number) => (total > 0 ? value / total : 0);
  const shareCell = (value: number) => (
    <td className="share-col">
      <div className="share-cell">
        <span className="share-bar" aria-hidden="true"><span style={{ width: `${share(value) * 100}%` }} /></span>
        <span className="share-value">{t.percent(share(value))}</span>
      </div>
    </td>
  );

  return (
    <>
      <button type="button" className="secondary wave-menu-toggle" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Icon name="table" size={15} /> {t.stats}
      </button>
      <dialog ref={dialog} className="stats-dialog" aria-labelledby="stats-title" onClose={() => setOpen(false)}
        onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation(); }}
        onClick={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
        {open && <div className="stats-body">
          <header className="stats-head">
            <h2 id="stats-title">{t.statsTitle}</h2>
            <button type="button" className="inspector-close" onClick={() => setOpen(false)} aria-label={t.closeStats}>
              <Icon name="close" size={16} />
            </button>
          </header>
          {towers.length === 0 && !routeWear
            ? <p className="panel-hint">{t.noTower}</p>
            : <div className="stats-scroll">
              <table className="stats-table">
                <caption className="sr-only">{t.statsCaption}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t.tower}</th>
                    <th scope="col">{t.cell}</th>
                    <th scope="col" className="num">{waveLabel}</th>
                    <th scope="col" className="num">{t.total}</th>
                    <th scope="col" className="share-col">{t.shareOfTotal}</th>
                  </tr>
                </thead>
                <tbody>
                  {towers.map((tower) => {
                    const { x, y } = cellPoint(world.map, tower.cell);
                    return (
                      <tr key={tower.cell} className={`tower-${tower.kind}`}>
                        <th scope="row">
                          <button type="button" className="tower-row-select" onClick={() => { setOpen(false); onSelect(tower.cell); }}>
                            <TowerIcon kind={tower.kind} />{t.towers[tower.kind]}
                          </button>
                        </th>
                        <td className="cell-pos">{x + 1}, {y + 1}</td>
                        <td className="num">{wave === 0 ? '—' : amount(tower.damageWave)}</td>
                        <td className="num">{amount(tower.damageTotal)}</td>
                        {shareCell(tower.damageTotal)}
                      </tr>
                    );
                  })}
                  {routeWear && <tr>
                    <th scope="row"><span className="route-row"><Icon name="route" size={16} />{t.routeWear}</span></th>
                    <td className="cell-pos">—</td>
                    <td className="num">{wave === 0 ? '—' : amount(routeDamageWave)}</td>
                    <td className="num">{amount(routeDamageTotal)}</td>
                    {shareCell(routeDamageTotal)}
                  </tr>}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row" colSpan={2}>{routeWear ? t.total : t.allTowers}</th>
                    <td className="num">{wave === 0 ? '—' : amount(waveTotal)}</td>
                    <td className="num">{amount(total)}</td>
                    <td className="share-col" />
                  </tr>
                </tfoot>
              </table>
            </div>}
          <p className="stats-note">{t.statsNote}</p>
        </div>}
      </dialog>
    </>
  );
}

function WaveMenu({ stats, waveInProgress }: { stats: RunStats; waveInProgress: boolean }) {
  const t = useTexts();
  const { open, setOpen, close, root } = useDropdown();

  return (
    <div className="wave-menu" ref={root}>
      <button type="button" className="secondary wave-menu-toggle" aria-expanded={open} aria-controls="wave-menu-panel" onClick={() => setOpen(!open)}>
        {t.waves} <Icon name="chevron" size={14} />
      </button>
      {open && <div className="wave-menu-panel" id="wave-menu-panel">
        <header className="wave-menu-head">
          <h2>{t.waveProgram}</h2>
          <button type="button" className="secondary" onClick={close}><Icon name="close" size={14} /> {t.closeWaves}</button>
        </header>
        <div className="wave-menu-scroll">
          {(waveInProgress || stats.wave > 0) && <dl className="wave-tally" aria-label={t.waveReport(stats.wave)}>
            <div><dt>{t.waveName(stats.wave)}</dt><dd>{waveInProgress ? t.running : t.done}</dd></div>
            <div><dt>{t.kills}</dt><dd>{stats.waveTally.kills}</dd></div>
            <div><dt>{t.exits}</dt><dd>{stats.waveTally.exits}</dd></div>
            <div><dt>{t.livesBalanceShort}</dt><dd>{signed(stats.waveTally.livesGained - stats.waveTally.livesLost)}</dd></div>
          </dl>}
          {stats.tier > 1 && <p className="wave-tier">{t.tierRule(stats.tier, tierHpFactor(stats.tier))}</p>}
          <p className="wave-rewards">{t.waveReward(waveReward(stats.tier))}</p>
          <ol className="wave-list" aria-label={t.waveProgram}>
            {WAVES.map((_, index) => {
              const inProgress = waveInProgress && stats.wave === index + 1;
              const done = index < tierCompleted(stats);
              return (
                <li className={`wave-option${done ? ' is-done' : ''}`} key={index} aria-current={inProgress ? 'step' : undefined}>
                  <span className="wave-number">{done ? '✓' : index + 1}</span>
                  <WaveDescription wave={index} tier={stats.tier} />
                </li>
              );
            })}
          </ol>
          <p className="lives-rule">{t.livesRule(GAME.defaultMonsterLives)}</p>
        </div>
      </div>}
    </div>
  );
}

interface InspectorProps {
  world: MazeWorld;
  structure: StructureView | undefined;
  cell: number | null;
  locked: boolean;
  moving: boolean;
  wave: number;
  waveInProgress: boolean;
  anchor: { x: number; y: number; width: number; height: number };
  onClose: () => void;
  onUpgrade: (track: UpgradeTrack) => void;
  onMove: () => void;
  onSell: () => void;
}

function Inspector({ world, structure, cell, locked, moving, wave, waveInProgress, anchor, onClose, onUpgrade, onMove, onSell }: InspectorProps) {
  const t = useTexts();
  const actions = structure && cell !== null && (
    <div className="inspector-actions">
      <button type="button" className="secondary" disabled={locked} aria-pressed={moving} onClick={onMove}>
        {moving ? t.cancelMove : t.move} <span className="build-cost">{t.free}</span>
      </button>
      <button type="button" className="secondary" disabled={locked} onClick={onSell}>
        {structure.type === 'tower' ? t.sell : t.remove} <span className="build-cost">+{t.gold(structure.type === 'tower' ? TOWER_REFUND : ECONOMY.wallRefund)}</span>
      </button>
    </div>
  );
  if (!structure || cell === null) return null;
  // Open beside the selected cell, on the side with the most room, so the structure stays visible.
  const toRight = anchor.x < anchor.width / 2;
  const below = anchor.y < anchor.height / 2;
  const position: CSSProperties = {
    [toRight ? 'left' : 'right']: `calc(${((toRight ? anchor.x + 1 : anchor.width - anchor.x) / anchor.width) * 100}% + 10px)`,
    [below ? 'top' : 'bottom']: `max(8px, ${((below ? anchor.y : anchor.height - anchor.y - 1) / anchor.height) * 100}% - 8px)`,
  };
  let title;
  let body;
  if (structure.type === 'wall') {
    title = <h3 id="inspector-title" className="inspector-title"><TerrainIcon type="wall" />{t.wall}</h3>;
    body = <><p className="panel-hint">{t.wallHelp}</p>{actions}</>;
  } else {
    const { kind, levels } = structure;
    const stats = towerStats(TOWERS[kind], levels);
    const next: Record<UpgradeTrack, ReturnType<typeof towerStats>> = {
      damage: towerStats(TOWERS[kind], { ...levels, damage: levels.damage + 1 }),
      speed: towerStats(TOWERS[kind], { ...levels, speed: levels.speed + 1 }),
    };
    title = <h3 id="inspector-title" className={`inspector-title tower-${kind}`}><TowerIcon kind={kind} />{t.towers[kind]}</h3>;
    body = (
      <>
        <dl className="damage-recap" aria-label={t.towerDamage}>
          <div>
            <dt>{wave === 0 ? t.damageNoWave : waveInProgress ? t.damageWaveRunning(wave) : t.damageWave(wave)}</dt>
            <dd>{wave === 0 ? '—' : t.number(Math.round(structure.damageWave))}</dd>
          </div>
          <div><dt>{t.damageTotal}</dt><dd>{t.number(Math.round(structure.damageTotal))}</dd></div>
        </dl>
        <dl className="inspector-stats">
          <div><dt>{t.upgrades.damage}</dt><dd>{stats.damage}</dd></div>
          <div><dt>{t.upgrades.speed}</dt><dd>{t.rate(stats.shotsPerSecond)} <small>{t.shotsPerSecond}</small></dd></div>
          <div><dt>{t.range}</dt><dd>{t.number(stats.range)} <small>{t.cells}</small></dd></div>
          {stats.splash !== undefined && <div><dt>{t.splashRadius}</dt><dd>{t.number(stats.splash)} <small>{t.cells}</small></dd></div>}
          <div><dt>{t.targets}</dt><dd>{stats.targets ?? t.allTargets}</dd></div>
          <div><dt>{t.damagePerSecond}</dt><dd>{t.rate(stats.damage * stats.shotsPerSecond)} <small>{t.perTarget}</small></dd></div>
        </dl>
        <div className="upgrade-list">
          {(['damage', 'speed'] as const).map((track) => {
            const cost = upgradeCost(levels[track]);
            return (
              <button key={track} type="button" className="secondary upgrade-option" disabled={world.previewUpgrade(cell, track) !== 'ok'} onClick={() => onUpgrade(track)}>
                <span className="upgrade-copy">
                  <strong>{t.upgrades[track]} <small>{t.level(levels[track])}</small></strong>
                  <small>{track === 'damage'
                    ? `${stats.damage} → ${next.damage.damage} (+${t.percent(UPGRADES.damageGrowth - 1)})`
                    : `${t.rate(stats.shotsPerSecond)} → ${t.rate(next.speed.shotsPerSecond)} ${t.shotsPerSecond} (+${t.percent(UPGRADES.speedGrowth - 1)})`}</small>
                </span>
                <span className="build-cost">{t.gold(cost)}</span>
              </button>
            );
          })}
        </div>
        <p className="panel-hint">{t.upgradeHelp}</p>
        {actions}
      </>
    );
  }
  return (
    <section className={`inspector-popover${toRight ? ' from-left' : ' from-right'}`} style={position} aria-labelledby="inspector-title">
      <div className="inspector-head">
        {title}
        <button type="button" className="inspector-close" onClick={onClose} aria-label={t.closeInspector} title={t.closeHint}>
          <Icon name="close" size={14} />
        </button>
      </div>
      {body}
    </section>
  );
}
