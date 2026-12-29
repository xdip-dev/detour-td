import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { TOWERS, TUTORIAL } from '../game/config';
import { cellAt, cellPoint } from '../game/grid';
import type { MazeMap } from '../game/grid';
import type { Navigation } from '../game/navigation';
import { tutorialTowerCell, tutorialWorld, wallChoices } from '../game/tutorial';
import type { RunStats } from '../game/world';
import { towerSpriteUrl, WALL_SPRITE } from '../rendering/structureSprites';
import { cellBox, CellNote } from './CellNote';
import { signed } from './i18n/format';
import { LocaleSwitch, useTexts } from './i18n/LocaleProvider';
import { Icon } from './Icon';
import { Logo } from './Logo';
import { MazeBoard } from './MazeBoard';
import { MonsterIcon } from './monsters';

/** Each one waits for a single thing: the scout, a click, or the monster. */
type Step = 'watch' | 'tower' | 'wall' | 'launch' | 'fight' | 'goal';
const STEP_NUMBERS: Record<Step, number> = { watch: 1, tower: 2, wall: 3, launch: 4, fight: 4, goal: 4 };
const STEP_COUNT = Math.max(...Object.values(STEP_NUMBERS));

/** Time to read the last message of the fight before the goal takes over. */
const LAST_MESSAGE_MS = 4000;

/**
 * The first minute of a new player, on a level of its own: watch the route, place a tower, place a
 * wall, launch. It touches neither the runs, nor their saves, nor the telemetry.
 */
export function Tutorial({ onLeave }: { onLeave: () => void }) {
  const t = useTexts();
  const [world] = useState(tutorialWorld);
  const [firstRoutes] = useState(() => world.navigation.routes);
  const [step, setStep] = useState<Step>('watch');
  const [ready, setReady] = useState(false);
  const [stopsReached, setStopsReached] = useState(0);
  const [hurried, setHurried] = useState(false);
  const [wall, setWall] = useState<number>();
  const [missed, setMissed] = useState<{ cell: number; blocked: boolean; serial: number }>();
  const [stats, setStats] = useState(() => world.stats());
  const [lastKill, setLastKill] = useState<{ count: number; cell: number }>();
  const { map } = world;
  const towerCell = tutorialTowerCell(world);
  const towerPoint = cellPoint(map, towerCell);
  const choices = step === 'wall' ? wallChoices(world) : undefined;
  const escaped = stats.finished > 0;
  // One monster, so every kill is worth the same.
  const killWorth = stats.livesGained / stats.killed;

  const onReady = useCallback(() => setReady(true), []);
  const publishStats = useCallback((next: RunStats) => {
    setStats(next);
    // A killed monster comes back where it fell: note that cell before it walks on.
    const [monster] = world.enemyViews();
    if (next.killed > 0 && monster) setLastKill(last => last?.count === next.killed ? last
      : { count: next.killed, cell: cellAt(world.map, Math.round(monster.x), Math.round(monster.y)) });
  }, [world]);

  useEffect(() => {
    if (!escaped) return;
    const timer = setTimeout(() => setStep('goal'), LAST_MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [escaped]);

  function placeTower() {
    if (world.dispatch({ type: 'place', cell: towerCell, tower: TUTORIAL.tower.kind }) !== 'ok') return;
    setMissed(undefined);
    setStep('wall');
  }

  function placeWall(cell: number) {
    if (world.dispatch({ type: 'place', cell }) === 'ok') {
      setWall(cell);
      setStep('launch');
    } else miss(cell, true);
  }

  function miss(cell: number, blocked: boolean) {
    setMissed({ cell, blocked, serial: (missed?.serial ?? 0) + 1 });
  }

  /** A click beside the cells offered always gets an answer: a faster scout, or where to click. */
  function clickBoard(cell: number) {
    if (step === 'watch') setHurried(true);
    else if (step === 'tower' || step === 'wall') miss(cell, false);
  }

  function launch() {
    if (world.dispatch({ type: 'start-wave' })) setStep('fight');
  }

  function message(): string | undefined {
    switch (step) {
      case 'watch': return t.tutorial.watch(map.checkpoints.map((_, i) => i + 1));
      case 'tower': return t.tutorial.placeTower;
      case 'wall': return t.tutorial.placeWall;
      case 'launch': return t.tutorial.detour;
      case 'fight': return escaped ? t.tutorial.escaped(stats.livesLost) : stats.killed > 0 ? t.tutorial.killed(killWorth, stats.killed) : undefined;
      case 'goal': return undefined;
    }
  }
  const caption = message();

  return (
    <div className="app-shell tutorial">
      <header className="top-bar">
        <Logo />
        <div className="tutorial-exit">
          <LocaleSwitch />
          <button type="button" className="secondary" onClick={onLeave}>{t.tutorial.skip}</button>
        </div>
      </header>
      <main className="tutorial-main" aria-label={t.tutorial.label} style={{ '--map-ratio': map.width / map.height } as CSSProperties}>
        <div className="tutorial-hud">
          <span className={`hud-stat lives${step === 'fight' && escaped ? ' is-lost' : stats.killed > 0 ? ' is-gained' : ''}`}>
            <Icon name="heart" size={20} /><b key={stats.lives}>{stats.lives}</b> {t.hudLives(stats.lives)}
          </span>
          <span className="tutorial-progress" role="img" aria-label={t.tutorial.progress(STEP_NUMBERS[step], STEP_COUNT)}>
            {Array.from({ length: STEP_COUNT }, (_, i) => <i key={i} className={i < STEP_NUMBERS[step] ? 'is-reached' : undefined} />)}
          </span>
        </div>
        <div className="tutorial-stage">
          <div className={`tutorial-caption${caption ? '' : ' is-empty'}`}>
            <p role="status">{caption && <span key={caption}>{caption}</span>}</p>
            {step === 'launch' && <button type="button" className="primary" autoFocus onClick={launch}>
              <Icon name="play" /> {t.tutorial.launch}
            </button>}
          </div>
          <div className="board-stage">
            <MazeBoard world={world} tool="select" selected={null} showRoute paused={false} locked speed={2}
              onEdit={(_, cell) => clickBoard(cell)} onStats={publishStats} onReady={onReady} />
            {step === 'watch' && ready && <Scout map={map} routes={firstRoutes} hurried={hurried} onStop={setStopsReached} onDone={() => setStep('tower')} />}
            {step === 'watch' && map.checkpoints.slice(0, stopsReached).map(cell => <span key={cell} className="tutorial-beacon" style={cellBox(map, cell)} />)}
            {step !== 'watch' && step !== 'goal' && <span className="tutorial-range" style={{
              left: `${(towerPoint.x + 0.5) / map.width * 100}%`,
              top: `${(towerPoint.y + 0.5) / map.height * 100}%`,
              width: `${TOWERS[TUTORIAL.tower.kind].range * 2 / map.width * 100}%`,
            }} />}
            {step === 'tower' && <button type="button" className="cell-target" style={cellBox(map, towerCell)} aria-label={t.tutorial.placeTower}
              autoFocus onClick={placeTower}>
              <img src={towerSpriteUrl(TUTORIAL.tower.kind)} alt="" draggable={false} />
            </button>}
            {choices?.detour.map((cell, i) => <button key={cell} type="button" className="cell-target is-wall" style={cellBox(map, cell)}
              aria-label={cellName(map, cell)} autoFocus={i === 0} onClick={() => placeWall(cell)}>
              <img src={WALL_SPRITE} alt="" draggable={false} />
            </button>)}
            {choices?.blocked.map(cell => <button key={cell} type="button" className="cell-target is-blocked" style={cellBox(map, cell)}
              aria-label={cellName(map, cell)} onClick={() => placeWall(cell)}>
              <Icon name="close" size={14} />
            </button>)}
            {step === 'launch' && <svg className="tutorial-old-route" viewBox={`0 0 ${map.width} ${map.height}`} aria-hidden="true">
              <path d={leftBehind(map, firstRoutes, world.navigation.routes)} />
            </svg>}
            <div role="status">
              {(step === 'tower' || step === 'wall') && missed && <CellNote key={missed.serial} grid={map} cell={missed.cell}
                tone={missed.blocked ? 'bad' : 'warn'} onFaded={() => setMissed(undefined)}>
                {missed.blocked ? t.refusedCell.route : t.tutorial.elsewhere(step === 'tower' ? 1 : choices!.detour.length)}
              </CellNote>}
              {step === 'launch' && wall !== undefined && <CellNote grid={map} cell={wall} tone="good">
                {t.cellRouteChange(world.navigation.distance - world.naturalDistance)}
              </CellNote>}
              {lastKill && !escaped && <CellNote key={lastKill.count} grid={map} cell={lastKill.cell} tone="good" onFaded={() => {}}>
                {t.tutorial.livesChange(killWorth)}
              </CellNote>}
              {step === 'fight' && escaped && <CellNote grid={map} cell={map.exit} tone="bad">{t.tutorial.livesChange(-stats.livesLost)}</CellNote>}
            </div>
          </div>
          {step === 'goal' && <section className="result-panel tutorial-goal" aria-labelledby="tutorial-balance tutorial-goal">
            <p id="tutorial-balance" className="tutorial-balance">
              <b className="is-gain">{signed(stats.livesGained)}</b> <b className="is-loss">{signed(-stats.livesLost)}</b> = <b className="is-gain">{t.tutorial.livesChange(stats.livesGained - stats.livesLost)}</b>
            </p>
            <h2 id="tutorial-goal">{t.tutorial.goal.split('\n').map(part => <span key={part}>{part}</span>)}</h2>
            <button type="button" className="primary" autoFocus onClick={onLeave}><Icon name="play" /> {t.tutorial.play}</button>
          </section>}
        </div>
      </main>
    </div>
  );
}

/** Column and row from 1, as everywhere in the interface. */
function cellName(map: MazeMap, cell: number): string {
  const { x, y } = cellPoint(map, cell);
  return `${x + 1}, ${y + 1}`;
}

/** The part of the first route the detour no longer takes, as an SVG path measured in cells. */
function leftBehind(map: MazeMap, before: Navigation['routes'], after: Navigation['routes']): string {
  const moves = (routes: Navigation['routes']) => routes.flatMap(route => route.slice(1).map((cell, i) => [route[i], cell]));
  const kept = new Set(moves(after).map(String));
  const at = (cell: number) => {
    const { x, y } = cellPoint(map, cell);
    return `${x + 0.5} ${y + 0.5}`;
  };
  return moves(before).filter(move => !kept.has(String(move))).map(([from, to]) => `M${at(from)}L${at(to)}`).join('');
}

/** Faster than any monster, with a halt on every waypoint; `hurry` times faster once the player clicks. */
const SCOUT = { cellsPerSecond: 10, departMs: 900, haltMs: 400, exitMs: 900, hurry: 4 } as const;

/** Runs the whole route once, telling how many waypoints it has reached after the spawn. */
function Scout({ map, routes, hurried, onStop, onDone }: {
  map: MazeMap;
  routes: Navigation['routes'];
  hurried: boolean;
  onStop: (reached: number) => void;
  onDone: () => void;
}) {
  const body = useRef<HTMLSpanElement>(null);
  const pace = useRef(1);

  useEffect(() => {
    pace.current = hurried ? SCOUT.hurry : 1;
  }, [hurried]);

  useEffect(() => {
    const path = [routes[0][0], ...routes.flatMap(route => route.slice(1))];
    /** Moves from the spawn to each waypoint, the exit last. */
    const stops: number[] = [];
    for (const route of routes) stops.push((stops.at(-1) ?? 0) + route.length - 1);
    let at = 0;
    let reached = 0;
    let wait: number = SCOUT.departMs;
    let last: number | undefined;

    function run(now: number) {
      // Frames stop while the tab is hidden: the scout then goes on from where it was.
      const elapsed = Math.min(now - (last ?? now), 100) * pace.current;
      last = now;
      const waited = Math.min(wait, elapsed);
      wait -= waited;
      if (reached === stops.length) {
        if (wait === 0) return onDone();
      } else {
        at = Math.min(at + (elapsed - waited) / 1000 * SCOUT.cellsPerSecond, stops[reached]);
        if (at === stops[reached]) {
          onStop(++reached);
          wait = reached === stops.length ? SCOUT.exitMs : SCOUT.haltMs;
        }
      }
      const from = cellPoint(map, path[Math.floor(at)]);
      const to = cellPoint(map, path[Math.ceil(at)]);
      const { style } = body.current!;
      style.left = `${(from.x + (to.x - from.x) * (at % 1)) / map.width * 100}%`;
      style.top = `${(from.y + (to.y - from.y) * (at % 1)) / map.height * 100}%`;
      if (to.x !== from.x) style.scale = to.x < from.x ? '-1 1' : '1 1';
      frame = requestAnimationFrame(run);
    }
    let frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  }, []);

  return <span ref={body} className="tutorial-scout" style={cellBox(map, map.spawn)}><MonsterIcon species="standard" /></span>;
}
