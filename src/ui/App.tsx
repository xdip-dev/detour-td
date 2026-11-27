import { useEffect, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { DEFAULT_SEED, ECONOMY, GAME, GENERATOR_VERSION, LIMITS, MONSTERS, monsterLives, TOWERS, TOWER_REFUND, towerStats, upgradeCost, UPGRADES, WAVES, waveSchedule } from '../game/config';
import type { MonsterKind, TowerKind, UpgradeTrack } from '../game/config';
import { generateMap } from '../game/generation';
import { MazeWorld } from '../game/world';
import type { EditResult, StructureView, WaveTally } from '../game/world';
import { Icon } from './Icon';
import { MazeBoard } from './MazeBoard';
import type { BuildTool, CombatSpeed } from '../rendering/mazeScene';

const SPEEDS: readonly CombatSpeed[] = [1, 2, 5, 10];

const SEED_LIMIT = 60;
const DEFAULT_HINT = 'Placez vos murs et vos tours, puis lancez la première vague.';
const TOWER_LABELS: Record<TowerKind, string> = { short: 'Explosion', dual: 'Multishot', long: 'Tir précis', freeze: 'Gel' };
const TOWER_KINDS: readonly TowerKind[] = ['long', 'dual', 'freeze', 'short'];
const TOOL_TABS = [
  { id: 'construction', label: 'Construction' },
  { id: 'skill', label: 'Skill' },
] as const;
type ToolTab = typeof TOOL_TABS[number]['id'];
const MONSTER_LABELS: Record<MonsterKind, string> = { heavy: 'Lourds', standard: 'Standards', fast: 'Rapides', brute: 'Brutes', boss: 'Boss' };
const format = new Intl.NumberFormat('fr-FR');
const LIVES_RULE = `Chaque élimination rend les vies du monstre (${GAME.defaultMonsterLives} par défaut) et il réapparaît à pleine vie. Chaque monstre qui atteint la sortie coûte autant de vies.`;

function signed(value: number): string {
  return value > 0 ? `+${value}` : value < 0 ? `−${-value}` : '0';
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count > 1 ? 's' : ''}`;
}

function waveSummary(wave: number, tally: WaveTally): string {
  const net = tally.livesGained - tally.livesLost;
  return `Vague ${wave} : ${plural(tally.kills, 'élimination')}, ${plural(tally.exits, 'sortie')}, ${signed(net)} ${Math.abs(net) > 1 ? 'vies' : 'vie'}.`;
}
const EDIT_FEEDBACK: Record<Exclude<EditResult, 'ok'>, string> = {
  locked: 'Construction disponible entre les vagues.',
  bounds: 'Cette case est hors de la carte.',
  terrain: 'Cette case contient un rocher. Utilisez « Casser un rocher » dans Skill.',
  'no-rock': 'Choisissez une case avec un rocher.',
  waypoint: 'Le départ, les balises et la sortie doivent rester libres.',
  occupied: 'Il y a déjà une construction sur cette case.',
  empty: 'Il n’y a rien à retirer sur cette case.',
  enemy: 'Un monstre occupe cette case ou s’y dirige.',
  route: 'Cette construction couperait le trajet obligatoire.',
  stranded: 'Cette construction coincerait un monstre déjà en route.',
  gold: 'Vous n’avez pas assez d’or pour cette action.',
  limit: `Limite atteinte : ${LIMITS.walls} murs et ${LIMITS.towers} tours au maximum. Déplacez ou retirez une construction.`,
  'no-tower': 'Seules les tours peuvent être améliorées.',
};
const UPGRADE_LABELS: Record<UpgradeTrack, string> = { damage: 'Dégâts', speed: 'Cadence' };
type ConstructionTool = Exclude<BuildTool, 'break-rock' | 'move'>;

function seedLink(seed: string): URL {
  const url = new URL(window.location.href);
  url.searchParams.set('seed', seed);
  url.searchParams.set('v', String(GENERATOR_VERSION));
  return url;
}

function initialSession() {
  const params = new URL(window.location.href).searchParams;
  const version = params.get('v');
  const supported = version === null || version === String(GENERATOR_VERSION);
  return {
    seed: supported ? params.get('seed')?.trim().slice(0, SEED_LIMIT) || DEFAULT_SEED : DEFAULT_SEED,
    serial: 0,
    hint: supported ? DEFAULT_HINT : 'Ce lien utilise une version inconnue du générateur. La carte de départ est affichée.',
  };
}

export function App() {
  const [session, setSession] = useState(initialSession);

  function generate(seed: string) {
    window.history.replaceState(null, '', seedLink(seed));
    setSession((previous) => ({ seed, serial: previous.serial + 1, hint: DEFAULT_HINT }));
  }

  return (
    <>
      <header className="site-header">
        <div className="site-bar">
          <div className="brand" aria-label="Dynamic TD">
            <span className="brand-mark"><Icon name="maze" size={22} /></span>
            Dynamic<span className="brand-accent">TD</span>
          </div>
          <div className="prototype-tag"><span /> Prototype <b>02</b></div>
        </div>
      </header>
      <main className="page">
        <div className="intro">
          <div className="eyebrow"><span /> Terrain d’essai</div>
          <h1>Le labyrinthe<span>.</span></h1>
          <p>Construisez le détour et défendez-le. Les monstres doivent franchir toutes les balises dans l’ordre.</p>
        </div>
        <Workbench key={session.serial} seed={session.seed} hint={session.hint} onGenerate={generate} />
        <footer className="footer">
          <span>Dynamic TD</span><span>Jalon 02 <span className="footer-dot">·</span> Tours et vagues</span>
        </footer>
      </main>
    </>
  );
}

function Workbench({ seed, hint, onGenerate }: { seed: string; hint: string; onGenerate: (seed: string) => void }) {
  const [world] = useState(() => new MazeWorld(generateMap(seed)));
  const [draft, setDraft] = useState(seed);
  const [toolTab, setToolTab] = useState<ToolTab>('construction');
  const [constructionTool, setConstructionTool] = useState<ConstructionTool>('select');
  const [rockToolSelected, setRockToolSelected] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [moving, setMoving] = useState(false);
  const [showRoute, setShowRoute] = useState(true);
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState<CombatSpeed>(1);
  const [stats, setStats] = useState(() => world.stats());
  const [status, setStatus] = useState({ text: hint, invalid: hint !== DEFAULT_HINT });
  const [baseDistance] = useState(world.navigation.distance);
  const distance = world.navigation.distance;
  const { map } = world;
  const waveInProgress = stats.phase === 'wave';
  const locked = stats.phase !== 'preparation';
  const ended = stats.phase === 'victory' || stats.phase === 'defeat';
  const nextWave = WAVES[stats.wave];
  const waveNet = stats.waveTally.livesGained - stats.waveTally.livesLost;
  const tool: BuildTool = moving ? 'move' : toolTab === 'construction' ? constructionTool : rockToolSelected ? 'break-rock' : 'select';
  const inspected = selected === null ? undefined : world.structureAt(selected);
  const counts = world.structureCounts;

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

  function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (waveInProgress) return;
    const value = draft.trim();
    if (!value) {
      setStatus({ text: 'Saisissez une seed ou tirez-en une au hasard.', invalid: true });
      return;
    }
    onGenerate(value);
  }

  function randomSeed() {
    if (waveInProgress) return;
    const [value] = crypto.getRandomValues(new Uint32Array(1));
    onGenerate(`LAB-${value.toString(36).toUpperCase().padStart(7, '0')}`);
  }

  async function copySeed() {
    const link = seedLink(seed);
    // Keep the shareable link in the address bar even if clipboard access is denied.
    window.history.replaceState(null, '', link);
    try {
      await navigator.clipboard.writeText(link.href);
      setStatus({ text: 'Lien de cette carte copié.', invalid: false });
    } catch {
      setStatus({ text: 'Le lien est prêt à copier dans la barre d’adresse.', invalid: false });
    }
  }

  function selectToolTab(tab: ToolTab) {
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
    const level = world.structureAt(selected);
    setStatus({
      text: result === 'ok' && level?.type === 'tower' ? `${UPGRADE_LABELS[track]} amélioré${track === 'speed' ? 'e' : 's'} : niveau ${level.levels[track]}.` : result === 'ok' ? '' : EDIT_FEEDBACK[result],
      invalid: result !== 'ok',
    });
  }

  function startMove() {
    if (selected === null || locked) return;
    setMoving(!moving);
    if (!moving) setStatus({ text: 'Choisissez la case de destination. Échap pour annuler.', invalid: false });
  }

  function handleToolTabKey(event: KeyboardEvent<HTMLDivElement>) {
    let next: ToolTab;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight': next = toolTab === 'construction' ? 'skill' : 'construction'; break;
      case 'Home': next = 'construction'; break;
      case 'End': next = 'skill'; break;
      default: return;
    }
    event.preventDefault();
    selectToolTab(next);
    event.currentTarget.querySelector<HTMLButtonElement>(`#${next}-tab`)?.focus();
  }

  function edit(mode: BuildTool, cell: number) {
    if (mode === 'select') {
      setSelected(world.structureAt(cell) ? cell : null);
      return;
    }
    const before = world.navigation.distance;
    let action: string;
    let result: EditResult;
    if (mode === 'move') {
      if (selected === null) return;
      action = world.towerAt(selected) ? 'Tour déplacée.' : 'Mur déplacé.';
      result = world.dispatch({ type: 'move', from: selected, to: cell });
      if (result === 'ok') {
        setSelected(cell);
        setMoving(false);
      }
    } else if (mode === 'remove') {
      action = world.towerAt(cell) ? 'Tour retirée.' : 'Mur retiré.';
      result = world.dispatch({ type: mode, cell });
    } else if (mode === 'break-rock') {
      action = 'Rocher cassé.';
      result = world.dispatch({ type: mode, cell });
    } else {
      action = mode === 'place' ? 'Mur posé.' : 'Tour posée.';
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
    const delta = change === 0 ? '' : ` Trajet : ${change > 0 ? '+' : '−'}${Math.abs(change)} cases.`;
    setStatus({ text: result === 'ok' ? action + delta : EDIT_FEEDBACK[result], invalid: result !== 'ok' });
  }

  function launchWave() {
    if (!nextWave || !world.dispatch({ type: 'start-wave' })) return;
    setStats(world.stats());
    setMoving(false);
    setPaused(false);
    setStatus({
      text: `Vague ${stats.wave + 1} lancée. ${waveSchedule(nextWave).length} monstres se dirigent vers la première balise.`,
      invalid: false,
    });
  }

  function restartWaves() {
    world.dispatch({ type: 'restart-waves' });
    setStats(world.stats());
    setSelected(null);
    setMoving(false);
    setPaused(false);
    setStatus({ text: 'Nouvelle partie : terrain, or et vies restaurés. Préparez la vague 1.', invalid: false });
  }

  return (
    <div className="workbench">
      <section className="board-panel surface" aria-labelledby="map-title">
        <div className="board-header">
          <div className="board-title">
            <span className="board-heading-icon"><Icon name="grid" size={18} /></span>
            <div>
              <h2 id="map-title">Carte du labyrinthe</h2>
              <span className="map-size">{map.width} × {map.height} cases</span>
            </div>
          </div>
          <button type="button" className="route-toggle" aria-pressed={showRoute} onClick={() => setShowRoute(!showRoute)}>
            <Icon name="route" size={16} /> Tracé <span className="switch-indicator" />
          </button>
        </div>
        <p className="sr-only" id="grid-instructions">Utilisez les flèches pour choisir une case, puis Entrée pour appliquer l’outil sélectionné.</p>
        <div className="session-hud" aria-live="polite">
          <strong>{stats.phase === 'preparation' ? 'Préparation' : stats.phase === 'wave' ? paused ? 'Combat en pause' : 'Combat' : stats.phase === 'victory' ? 'Victoire' : 'Défaite'}</strong>
          <span>{stats.lives} vies</span><span>{stats.gold} or</span><span>{stats.phase === 'preparation' ? `Prochaine vague ${stats.wave + 1}` : `Vague ${stats.wave}`} / {WAVES.length}</span><span>{stats.damage} dégâts utiles</span>
        </div>
        <p className="lives-rule">{LIVES_RULE}</p>
        {ended && <section className="result-panel" aria-label="Bilan final">
          <h2>{stats.phase === 'victory' ? 'Victoire !' : 'Défaite'}</h2>
          <p>{stats.completed} / {WAVES.length} vagues terminées · {stats.lives} vies restantes · {stats.livesGained} vies gagnées · {stats.livesLost} vies perdues ({signed(stats.livesGained - stats.livesLost)}) · {stats.killed} éliminations · {stats.damage} dégâts utiles</p>
          <button className="primary" onClick={restartWaves}>Rejouer la même seed</button>
        </section>}
        <MazeBoard speed={speed} locked={locked} world={world} tool={tool} selected={inspected ? selected : null} showRoute={showRoute} paused={paused} onEdit={edit} onStats={setStats} />
        <ul className="legend" aria-label="Légende">
          <li><span className="legend-spawn">▶</span> Départ</li>
          <li><span className="legend-check">1</span> Balise</li>
          <li><span className="legend-exit">□</span> Sortie</li>
          <li><span className="legend-rock" /> Rocher</li>
          <li><span className="legend-wall" /> Mur</li>
          <li><span className="legend-tower" /> Tour</li>
          <li><span className="legend-enemy">··</span> Monstre</li>
        </ul>
        <div className={`feedback${status.invalid ? ' invalid' : ''}`} role="status">
          <Icon name="hint" size={16} /><span>{status.text.startsWith('Vague ') && stats.phase !== 'wave'
            ? `${waveSummary(stats.wave, stats.waveTally)} ${ended ? 'Partie terminée. Consultez votre bilan ou rejouez la même seed.' : 'Réorganisez votre défense avant de lancer la suivante.'}`
            : status.text}</span>
        </div>
      </section>

      <aside className="sidebar surface" aria-label="Commandes du labyrinthe">
        <section className="tool-panel">
          <div className="panel-heading"><span className="section-index">01</span><h2>Génération</h2><span className="version-tag">V{map.version}</span></div>
          <form onSubmit={generate}>
            <label htmlFor="seed">Seed de la carte</label>
            <div className="seed-row">
              <input disabled={waveInProgress} id="seed" type="text" value={draft} maxLength={SEED_LIMIT} spellCheck={false} autoComplete="off" onChange={(event) => setDraft(event.target.value)} />
              <button type="button" className="icon-btn" onClick={randomSeed} disabled={waveInProgress} title="Seed aléatoire" aria-label="Seed aléatoire"><Icon name="random" /></button>
              <button type="button" className="icon-btn" onClick={copySeed} title="Copier le lien de la carte" aria-label="Copier le lien de la carte"><Icon name="link" /></button>
            </div>
            <button className="secondary generate" type="submit" disabled={waveInProgress}>Générer la carte <Icon name="arrow" size={16} /></button>
          </form>
        </section>

        <section className="tool-panel">
          <div className="panel-heading">
            <span className="section-index">02</span>
            <div className="action-tabs" role="tablist" aria-label="Outils du labyrinthe" onKeyDown={handleToolTabKey}>
              {TOOL_TABS.map(({ id, label }) => (
                <button key={id} id={`${id}-tab`} type="button" role="tab" tabIndex={toolTab === id ? 0 : -1}
                  aria-selected={toolTab === id} aria-controls={`${id}-panel`} onClick={() => selectToolTab(id)}>
                  {label}
                </button>
              ))}
            </div>
            <output className="gold-balance" aria-label="Or disponible">{stats.gold} or</output>
          </div>
          <p className="panel-hint" role="status">{locked ? ended ? 'Partie terminée. Rejouez pour construire.' : 'Construction disponible entre les vagues' : 'Préparez votre défense, puis lancez la prochaine vague.'}</p>
          <div id="construction-panel" role="tabpanel" aria-labelledby="construction-tab" hidden={toolTab !== 'construction'}>
            <div className="tool-picker" role="group" aria-label="Outil de construction">
              <button type="button" className="select-tool" aria-pressed={constructionTool === 'select' && !moving} onClick={() => chooseConstructionTool('select')}>
                Sélection <kbd>Échap</kbd>
              </button>
              <button type="button" disabled={locked} aria-pressed={constructionTool === 'place'} onClick={() => chooseConstructionTool('place')}>
                <Icon name="block" size={16} /> Mur <span className="build-cost">{ECONOMY.wallCost} or</span>
              </button>
              <button type="button" disabled={locked} aria-pressed={constructionTool === 'remove'} onClick={() => chooseConstructionTool('remove')}><Icon name="remove" size={16} /> Retirer</button>
            </div>
            <p className="structure-counts">
              <span className={counts.walls >= LIMITS.walls ? 'full' : undefined}>Murs <b>{counts.walls} / {LIMITS.walls}</b></span>
              <span className={counts.towers >= LIMITS.towers ? 'full' : undefined}>Tours <b>{counts.towers} / {LIMITS.towers}</b></span>
            </p>
            <div className="tower-picker" role="group" aria-label="Type de tour">
              {TOWER_KINDS.map((kind) => {
                const tower = TOWERS[kind];
                return (
                  <button className={`tower-option tower-${kind}`} key={kind} type="button" disabled={locked} aria-pressed={constructionTool === kind}
                    onClick={() => chooseConstructionTool(kind)}>
                    <span className="tower-swatch" />
                    <span className="tower-copy">
                      <strong>{TOWER_LABELS[kind]}</strong>
                      <small>
                        {format.format(tower.range)} cases · {tower.damage} dégâts ·{' '}
                        {'targets' in tower && <>{tower.targets} {tower.targets > 1 ? 'cibles' : 'cible'} · </>}
                        {format.format(tower.shotsPerSecond)} tir/s
                      </small>
                      {kind === 'freeze' && <small>Ralentit de {TOWERS.freeze.slowFraction * 100} % pendant {TOWERS.freeze.slowSeconds} s, sans cumul</small>}
                      {kind === 'short' && <small>Explosion centrée sur la tour, toutes les cibles à portée</small>}
                    </span>
                    <span className="build-cost">{ECONOMY.towerCost} or</span>
                  </button>
                );
              })}
            </div>
            <p className="panel-hint">L’outil reste actif après une pose · Échap pour revenir à la sélection. Retirer ou clic droit · Mur +{ECONOMY.wallRefund} or · Tour +{TOWER_REFUND} or (améliorations non remboursées).</p>
          </div>
          <div id="skill-panel" role="tabpanel" aria-labelledby="skill-tab" hidden={toolTab !== 'skill'}>
            <button className="secondary skill-action" type="button" disabled={locked} aria-pressed={rockToolSelected}
              onClick={() => setRockToolSelected(!rockToolSelected)}>
              Casser un rocher <span className="build-cost">{ECONOMY.rockRemovalCost} or</span>
            </button>
            <p className="panel-hint">{rockToolSelected ? 'Sélectionnez le rocher à casser sur la carte.' : 'Activez ce skill pour cibler un rocher sur la carte.'}</p>
          </div>
          <div className="route-stat"><span>Longueur du trajet</span><strong>{distance} <small>cases</small></strong>
            {distance !== baseDistance && <span className="route-delta">{distance > baseDistance ? '+' : ''}{distance - baseDistance}</span>}
          </div>
        </section>

        <Inspector world={world} structure={inspected} cell={selected} locked={locked} moving={moving}
          onUpgrade={upgrade} onMove={startMove} onSell={() => selected !== null && edit('remove', selected)} />

        <section className="tool-panel">
          <div className="panel-heading">
            <span className="section-index">04</span><h2>Vagues</h2>
            <button type="button" className="secondary restart-waves" onClick={restartWaves}
              title="Réinitialiser entièrement la partie sur cette seed">
              <Icon name="restart" size={15} /> {waveInProgress ? 'Recommencer la partie' : 'Rejouer la même seed'}
            </button>
          </div>
          <div className="simulation-actions">
            <button type="button" className="primary" onClick={launchWave} disabled={locked || !nextWave}>
              <Icon name="play" size={16} />
              {ended ? 'Partie terminée' : waveInProgress ? `Vague ${stats.wave} en cours` : nextWave ? `Lancer la vague ${stats.wave + 1}` : 'Vagues terminées'}
            </button>
            <button type="button" className="icon-btn pause" onClick={() => setPaused(!paused)} disabled={!waveInProgress}
              title={paused ? 'Reprendre' : 'Mettre en pause'} aria-label={paused ? 'Reprendre' : 'Mettre en pause'}>
              <Icon name={paused ? 'play' : 'pause'} />
            </button>
          </div>
          <div className="speed-controls" role="group" aria-label="Vitesse du combat">{SPEEDS.map(value => <button key={value} className="secondary" aria-pressed={speed === value} onClick={() => setSpeed(value)}>×{value}</button>)}</div>
          <p className="wave-rewards">+{ECONOMY.waveReward} or par vague terminée · aucune prime d’or par élimination</p>
          <ol className="wave-list" aria-label="Programme des vagues">
            {WAVES.map((wave, index) => {
              const inProgress = waveInProgress && stats.wave === index + 1;
              return (
                <li className="wave-option" key={index} aria-current={inProgress ? 'step' : undefined}>
                  <span className="wave-description">
                    <strong>{index + 1}. {index < stats.completed ? '✓ ' : ''}{wave.groups.map(group => `${MONSTER_LABELS[group.monster]} × ${group.count}`).join(' + ')}</strong>
                    {wave.groups.map(group => <small key={group.monster}>{MONSTER_LABELS[group.monster]} : {MONSTERS[group.monster].hp} PV · {MONSTERS[group.monster].cellsPerSecond} cases/s · {monsterLives(group.monster)} vie{monsterLives(group.monster) > 1 ? 's' : ''}</small>)}
                  </span>
                </li>
              );
            })}
          </ol>
          <div className="run-stats">
            <div><strong>{stats.active + stats.waiting}</strong><span>Restants</span></div>
            <div><strong>{stats.waveTally.kills}</strong><span>Éliminations</span></div>
            <div><strong>{signed(waveNet)}</strong><span>Bilan vies</span></div>
          </div>
          <ol className="checkpoint-stats" aria-label="Nombre de monstres passés par chaque balise">
            {stats.segmentsReached.slice(0, -1).map((count, index) => (
              <li key={index}><span>Balise {index + 1}</span><strong>{count}</strong></li>
            ))}
          </ol>
        </section>
      </aside>
    </div>
  );
}

interface InspectorProps {
  world: MazeWorld;
  structure: StructureView | undefined;
  cell: number | null;
  locked: boolean;
  moving: boolean;
  onUpgrade: (track: UpgradeTrack) => void;
  onMove: () => void;
  onSell: () => void;
}

function rate(value: number): string {
  return format.format(Math.round(value * 100) / 100);
}

function Inspector({ world, structure, cell, locked, moving, onUpgrade, onMove, onSell }: InspectorProps) {
  const actions = structure && cell !== null && (
    <div className="inspector-actions">
      <button type="button" className="secondary" disabled={locked} aria-pressed={moving} onClick={onMove}>
        {moving ? 'Annuler le déplacement' : 'Déplacer'} <span className="build-cost">gratuit</span>
      </button>
      <button type="button" className="secondary" disabled={locked} onClick={onSell}>
        {structure.type === 'tower' ? 'Vendre' : 'Retirer'} <span className="build-cost">+{structure.type === 'tower' ? TOWER_REFUND : ECONOMY.wallRefund} or</span>
      </button>
    </div>
  );
  let body;
  if (!structure || cell === null) {
    body = <p className="panel-hint">Avec l’outil Sélection, cliquez sur une tour ou un mur pour l’inspecter.</p>;
  } else if (structure.type === 'wall') {
    body = <><h3 className="inspector-title">Mur</h3><p className="panel-hint">Bloque le passage sans attaquer.</p>{actions}</>;
  } else {
    const { kind, levels } = structure;
    const stats = towerStats(TOWERS[kind], levels);
    const next: Record<UpgradeTrack, ReturnType<typeof towerStats>> = {
      damage: towerStats(TOWERS[kind], { ...levels, damage: levels.damage + 1 }),
      speed: towerStats(TOWERS[kind], { ...levels, speed: levels.speed + 1 }),
    };
    body = (
      <>
        <h3 className={`inspector-title tower-${kind}`}><span className="tower-swatch" />{TOWER_LABELS[kind]}</h3>
        <dl className="inspector-stats">
          <div><dt>Dégâts</dt><dd>{stats.damage}</dd></div>
          <div><dt>Cadence</dt><dd>{rate(stats.shotsPerSecond)} <small>tir/s</small></dd></div>
          <div><dt>Portée</dt><dd>{format.format(stats.range)} <small>cases</small></dd></div>
          <div><dt>Cibles</dt><dd>{stats.targets ?? 'toutes'}</dd></div>
          <div><dt>Dégâts/s</dt><dd>{rate(stats.damage * stats.shotsPerSecond)} <small>par cible</small></dd></div>
        </dl>
        <div className="upgrade-list">
          {(['damage', 'speed'] as const).map((track) => {
            const cost = upgradeCost(levels[track]);
            return (
              <button key={track} type="button" className="secondary upgrade-option" disabled={world.previewUpgrade(cell, track) !== 'ok'} onClick={() => onUpgrade(track)}>
                <span className="upgrade-copy">
                  <strong>{UPGRADE_LABELS[track]} <small>niv. {levels[track]}</small></strong>
                  <small>{track === 'damage'
                    ? `${stats.damage} → ${next.damage.damage} (+${UPGRADES.damagePerLevel})`
                    : `${rate(stats.shotsPerSecond)} → ${rate(next.speed.shotsPerSecond)} tir/s (+${UPGRADES.speedPerLevel * 100} %)`}</small>
                </span>
                <span className="build-cost">{cost} or</span>
              </button>
            );
          })}
        </div>
        <p className="panel-hint">Améliorations possibles pendant les vagues, non remboursées à la vente.</p>
        {actions}
      </>
    );
  }
  return (
    <section className="tool-panel inspector" aria-labelledby="inspector-title">
      <div className="panel-heading"><span className="section-index">03</span><h2 id="inspector-title">Inspecteur</h2></div>
      {body}
    </section>
  );
}
