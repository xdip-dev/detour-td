import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent, KeyboardEvent } from 'react';
import { cellPoint } from '../game/grid';
import { DEFAULT_SEED, ECONOMY, GAME, GENERATOR_VERSION, LIMITS, MODIFIERS, SHOP, tierHpFactor, TOWERS, TOWER_REFUND, towerStats, upgradeCost, UPGRADES, WAVES, waveSchedule } from '../game/config';
import type { ModifierId, ModifierRef, MonsterSpec, SpeciesId, TowerKind, UpgradeTrack } from '../game/config';
import { monsterStats, resolveModifier } from '../game/monster';
import { generateMap } from '../game/generation';
import { MazeWorld } from '../game/world';
import type { EditResult, RunStats, StructureView, WaveTally } from '../game/world';
import { Icon } from './Icon';
import { Logo } from './Logo';
import { MazeBoard } from './MazeBoard';
import { MARKER_SPRITES, RUIN_SPRITES, towerSpriteUrl, WALL_SPRITE } from '../rendering/structureSprites';
import type { BuildTool, CombatSpeed } from '../rendering/mazeScene';

function TerrainIcon({ type }: { type: 'wall' | 'ruin' }) {
  return <img className="terrain-icon" src={type === 'wall' ? WALL_SPRITE : RUIN_SPRITES[0]} alt="" draggable={false} />;
}

function MonsterIcon({ species }: { species: SpeciesId }) {
  return <span className="monster-icon" aria-hidden="true" style={{ backgroundImage: `url(sprites/${species}.png)` }} />;
}

function TowerIcon({ kind }: { kind: TowerKind }) {
  return <img className="tower-icon" src={towerSpriteUrl(kind)} alt="" draggable={false} />;
}

const SPEEDS: readonly CombatSpeed[] = [1, 2, 5, 10];

const SEED_LIMIT = 60;
const DEFAULT_HINT = 'Placez vos murs et vos tours, puis lancez la première vague.';
const TOWER_LABELS: Record<TowerKind, string> = { short: 'Explosion', dual: 'Multishot', long: 'Tir précis', freeze: 'Gel' };
const TOWER_KINDS: readonly TowerKind[] = ['long', 'dual', 'freeze', 'short'];
const TOOL_TABS = [
  { id: 'construction', label: 'Construction' },
  { id: 'shop', label: 'Shop' },
] as const;
type ToolTab = typeof TOOL_TABS[number]['id'];
const SPECIES_LABELS: Record<SpeciesId, string> = { heavy: 'Lourds', standard: 'Standards', fast: 'Rapides', tank: 'Tanks', brute: 'Brutes', boss: 'Boss' };
// `sign` tells how a power other than the default reads: a factor (×4) or an addition (+2).
const MODIFIER_LABELS: Record<ModifierId, { name: string; sign: '×' | '+' }> = {
  armored: { name: 'blindés', sign: '+' },
  elite: { name: 'élites', sign: '×' },
  swift: { name: 'véloces', sign: '×' },
};

function modifierLabel(ref: ModifierRef): string {
  const { id, power } = resolveModifier(ref);
  const { name, sign } = MODIFIER_LABELS[id];
  return power === MODIFIERS[id].power ? name : `${name} ${sign}${format.format(power)}`;
}

function groupLabel(spec: MonsterSpec): string {
  return [SPECIES_LABELS[spec.species], ...(spec.modifiers ?? []).map(modifierLabel)].join(' ');
}

function groupStats(spec: MonsterSpec, tier: number): string {
  const { hp, cellsPerSecond, armor, lives } = monsterStats(spec, tier);
  return [`${hp} PV`, `${format.format(cellsPerSecond)} cases/s`, ...(armor > 0 ? [`armure ${armor}`] : []), plural(lives, 'vie')].join(', ');
}
const format = new Intl.NumberFormat('fr-FR');
const LIVES_RULE = `Chaque élimination rend les vies du monstre (${GAME.defaultMonsterLives} par défaut) et il réapparaît à pleine vie. Chaque monstre qui atteint la sortie coûte autant de vies.`;

function signed(value: number): string {
  return value > 0 ? `+${value}` : value < 0 ? `−${-value}` : '0';
}

/** Health factor of the monsters on a palier, as shown to the player: ×1,33. */
function hpFactorLabel(tier: number): string {
  return `×${rate(tierHpFactor(tier))}`;
}

/** Waves cleared on the palier being played; every palier plays all of WAVES. */
function tierCompleted(stats: RunStats): number {
  return stats.completed - (stats.tier - 1) * WAVES.length;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count > 1 ? 's' : ''}`;
}

function waveSummary(wave: number, tally: WaveTally): string {
  const net = tally.livesGained - tally.livesLost;
  return `Vague ${wave} : ${plural(tally.kills, 'élimination')}, ${plural(tally.exits, 'sortie')}, ${signed(net)} ${Math.abs(net) > 1 ? 'vies' : 'vie'}.`;
}
const EDIT_FEEDBACK: Record<Exclude<EditResult, 'ok' | 'limit'>, string> = {
  locked: 'Construction disponible entre les vagues.',
  bounds: 'Cette case est hors de la carte.',
  terrain: 'Cette case contient une ruine. Utilisez « Démolir une ruine » dans le Shop.',
  'no-rock': 'Choisissez une case avec une ruine.',
  waypoint: 'Le départ, les balises et la sortie doivent rester libres.',
  occupied: 'Il y a déjà une construction sur cette case.',
  empty: 'Il n’y a rien à retirer sur cette case.',
  enemy: 'Un monstre occupe cette case ou s’y dirige.',
  route: 'Cette construction couperait le trajet obligatoire.',
  stranded: 'Cette construction coincerait un monstre déjà en route.',
  gold: 'Vous n’avez pas assez d’or pour cette action.',
  'no-tower': 'Seules les tours peuvent être améliorées.',
  'sold-out': 'Déjà acheté sur ce palier : le stock revient au palier suivant.',
};

function editFeedback(result: Exclude<EditResult, 'ok'>, towerLimit: number): string {
  return result === 'limit'
    ? `Limite atteinte : ${LIMITS.walls} murs et ${towerLimit} tours au maximum. Déplacez ou retirez une construction, ou achetez un emplacement de tour dans le Shop.`
    : EDIT_FEEDBACK[result];
}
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

  return <Workbench key={session.serial} seed={session.seed} hint={session.hint} onGenerate={generate} />;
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
  const tierCleared = stats.phase === 'victory';
  const ended = tierCleared || stats.phase === 'defeat';
  const nextWave = WAVES[stats.wave];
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
      text: result === 'ok' && level?.type === 'tower' ? `${UPGRADE_LABELS[track]} amélioré${track === 'speed' ? 'e' : 's'} : niveau ${level.levels[track]}.` : result === 'ok' ? '' : editFeedback(result, stats.towerLimit),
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
      action = 'Ruine démolie.';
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
    setStatus({ text: result === 'ok' ? action + delta : editFeedback(result, stats.towerLimit), invalid: result !== 'ok' });
  }

  function buyTowerSlot() {
    const result = world.dispatch({ type: 'buy', item: 'towerSlot' });
    if (result === 'ok') setStats(world.stats());
    setStatus({
      text: result === 'ok' ? `Emplacement acheté : ${world.towerLimit} tours au maximum.` : editFeedback(result, world.towerLimit),
      invalid: result !== 'ok',
    });
  }

  function continueTier() {
    if (!world.dispatch({ type: 'next-tier' })) return;
    const next = world.stats();
    setStats(next);
    setSelected(null);
    setMoving(false);
    setPaused(false);
    setStatus({
      text: `Palier ${next.tier} : mêmes vagues, PV des monstres ${hpFactorLabel(next.tier)}. Shop réapprovisionné. Préparez la vague 1.`,
      invalid: false,
    });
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
    setStatus({ text: 'Nouvelle partie au palier 1 : terrain, or, vies et shop restaurés. Préparez la vague 1.', invalid: false });
  }

  const phaseLabel = stats.phase === 'preparation' ? 'Préparation' : stats.phase === 'wave' ? paused ? 'En pause' : 'Combat' : tierCleared ? 'Palier terminé' : 'Défaite';
  const selectedPoint = inspected && selected !== null ? cellPoint(map, selected) : null;

  return (
    <div className="app-shell">
      <header className="top-bar">
        <Logo />
        <form className="seed-form" onSubmit={generate} aria-label="Génération de la carte">
          <label htmlFor="seed">Seed</label>
          <input disabled={waveInProgress} id="seed" type="text" value={draft} maxLength={SEED_LIMIT} spellCheck={false} autoComplete="off" onChange={(event) => setDraft(event.target.value)} />
          <button type="button" className="icon-btn" onClick={randomSeed} disabled={waveInProgress} title="Seed aléatoire" aria-label="Seed aléatoire"><Icon name="random" /></button>
          <button type="button" className="icon-btn" onClick={copySeed} title="Copier le lien de la carte" aria-label="Copier le lien de la carte"><Icon name="link" /></button>
          <button className="secondary generate" type="submit" disabled={waveInProgress}>Générer</button>
          <span className="version-tag" title="Version du générateur">v{map.version}</span>
        </form>
      </header>

      <main className="workbench" style={{ '--map-ratio': map.width / map.height } as CSSProperties}>
      <section className="board-panel" aria-labelledby="map-title">
        <h2 id="map-title" className="sr-only">Carte du labyrinthe, {map.width} × {map.height} cases</h2>
        <div className="command-bar">
          <div className="session-hud" aria-live="polite">
            <span className={`phase-chip phase-${stats.phase}${paused && waveInProgress ? ' is-paused' : ''}`}>{phaseLabel}</span>
            <span className="hud-stat tier" title={`PV des monstres ${hpFactorLabel(stats.tier)}`}><Icon name="crown" /> Palier <b>{stats.tier}</b>
              {stats.tier > 1 && <small>PV {hpFactorLabel(stats.tier)}</small>}</span>
            <span className="hud-stat lives"><Icon name="heart" /><b>{stats.lives}</b> vies</span>
            <span className="hud-stat gold"><Icon name="coin" /><b>{stats.gold}</b> or</span>
            <span className="hud-stat waves"><Icon name="flag" /><b>{stats.phase === 'preparation' ? Math.min(stats.wave + 1, WAVES.length) : stats.wave}</b>/{WAVES.length} vagues</span>
            {waveInProgress
              ? <span className="hud-stat"><MonsterIcon species="standard" /><b>{stats.active + stats.waiting}</b> restants</span>
              : nextWave && !ended && <span className="hud-stat"><MonsterIcon species="standard" /><b>{waveSchedule(nextWave).length}</b> à venir</span>}
          </div>
          <div className="wave-controls">
            <StatsDialog world={world} wave={stats.wave} waveInProgress={waveInProgress}
              onSelect={(cell) => { setSelected(cell); setMoving(false); }} />
            <WaveMenu stats={stats} waveInProgress={waveInProgress} />
            <div className="speed-controls" role="group" aria-label="Vitesse du combat">
              {SPEEDS.map(value => <button key={value} type="button" aria-pressed={speed === value} onClick={() => setSpeed(value)}>×{value}</button>)}
            </div>
            <button type="button" className="icon-btn pause" onClick={() => setPaused(!paused)} disabled={!waveInProgress}
              title={paused ? 'Reprendre' : 'Mettre en pause'} aria-label={paused ? 'Reprendre' : 'Mettre en pause'}>
              <Icon name={paused ? 'play' : 'pause'} />
            </button>
            <button type="button" className="primary launch" onClick={tierCleared ? continueTier : launchWave} disabled={!tierCleared && (locked || !nextWave)}>
              <Icon name="play" size={16} />
              {tierCleared ? `Continuer au palier ${stats.tier + 1}` : ended ? 'Partie terminée' : waveInProgress ? 'Vague en cours' : nextWave ? `Lancer la vague ${stats.wave + 1}` : 'Vagues terminées'}
            </button>
          </div>
        </div>
        <p className="sr-only" id="grid-instructions">Utilisez les flèches pour choisir une case, puis Entrée pour appliquer l’outil sélectionné.</p>
        <div className="board-stage">
          <MazeBoard speed={speed} locked={locked} world={world} tool={tool} selected={inspected ? selected : null} showRoute={showRoute} paused={paused} onEdit={edit} onStats={setStats} />
          {selectedPoint && !moving && <Inspector world={world} structure={inspected} cell={selected} locked={locked} moving={moving} wave={stats.wave} waveInProgress={waveInProgress}
            anchor={{ x: selectedPoint.x, y: selectedPoint.y, width: map.width, height: map.height }}
            onClose={() => { setSelected(null); setMoving(false); }}
            onUpgrade={upgrade} onMove={startMove} onSell={() => selected !== null && edit('remove', selected)} />}
          {ended && <section className="result-panel" aria-label={tierCleared ? `Bilan du palier ${stats.tier}` : 'Bilan final'}>
            <h2><img className="terrain-icon" src={tierCleared ? MARKER_SPRITES.checkpoint : MARKER_SPRITES.exit} alt="" />{tierCleared ? `Palier ${stats.tier} terminé !` : 'Défaite'}</h2>
            <dl className="result-stats">
              <div><dt>Palier</dt><dd>{stats.tier}{stats.tier > 1 && <small> (PV {hpFactorLabel(stats.tier)})</small>}</dd></div>
              <div><dt>Vagues terminées</dt><dd>{tierCompleted(stats)} / {WAVES.length}{stats.tier > 1 && <small> ({stats.completed} au total)</small>}</dd></div>
              <div><dt>Vies restantes</dt><dd>{stats.lives}</dd></div>
              <div><dt>Bilan des vies</dt><dd>{signed(stats.livesGained - stats.livesLost)} <small>(+{stats.livesGained} / −{stats.livesLost})</small></dd></div>
              <div><dt>Éliminations</dt><dd>{stats.killed}</dd></div>
              <div><dt>Dégâts utiles</dt><dd>{stats.damage}</dd></div>
            </dl>
            {tierCleared && <p className="result-note">
              Au palier {stats.tier + 1}, les mêmes vagues reviennent avec des PV {hpFactorLabel(stats.tier + 1)}. Constructions, améliorations, or et vies sont conservés ; le shop est réapprovisionné.
            </p>}
            <div className="result-actions">
              {tierCleared && <button type="button" className="primary" onClick={continueTier}>Continuer au palier {stats.tier + 1}</button>}
              <button type="button" className={tierCleared ? 'secondary' : 'primary'} onClick={restartWaves}>Rejouer la même seed</button>
            </div>
          </section>}
        </div>
        <div className="board-footer">
          <div className={`feedback${status.invalid ? ' invalid' : ''}`} role="status">
            <Icon name="hint" size={16} /><span>{status.text.startsWith('Vague ') && stats.phase !== 'wave'
              ? `${waveSummary(stats.wave, stats.waveTally)} ${tierCleared ? `Palier ${stats.tier} terminé : continuez au palier ${stats.tier + 1} ou rejouez la même seed.` : ended ? 'Partie terminée. Consultez votre bilan ou rejouez la même seed.' : 'Réorganisez votre défense avant de lancer la suivante.'}`
              : status.text}</span>
          </div>
          <button type="button" className="route-toggle" aria-pressed={showRoute} onClick={() => setShowRoute(!showRoute)}>
            <Icon name="route" size={16} /> Tracé <span className="switch-indicator" />
          </button>
          <button type="button" className="secondary restart-waves" onClick={restartWaves} title="Réinitialiser entièrement la partie sur cette seed">
            <Icon name="restart" size={15} /> {waveInProgress ? 'Recommencer' : 'Rejouer la seed'}
          </button>
        </div>
        <ul className="legend" aria-label="Légende">
          <li><img className="terrain-icon" src={MARKER_SPRITES.spawn} alt="" /> Départ</li>
          <li><span className="legend-check"><img className="terrain-icon" src={MARKER_SPRITES.checkpoint} alt="" />1</span> Balise</li>
          <li><img className="terrain-icon" src={MARKER_SPRITES.exit} alt="" /> Sortie</li>
          <li><TerrainIcon type="ruin" /> Ruine</li>
          <li><TerrainIcon type="wall" /> Mur</li>
          <li><TowerIcon kind="dual" /> Tour</li>
          <li><MonsterIcon species="standard" /> Monstre</li>
          <li><Icon name="crown" /> Élite</li>
          <li><MonsterIcon species="boss" /> Boss</li>
        </ul>
      </section>

      <aside className="build-rail" aria-label="Construction">
        <section className="tool-panel">
          <div className="panel-heading">
            <div className="action-tabs" role="tablist" aria-label="Outils du labyrinthe" onKeyDown={handleToolTabKey}>
              {TOOL_TABS.map(({ id, label }) => (
                <button key={id} id={`${id}-tab`} type="button" role="tab" tabIndex={toolTab === id ? 0 : -1}
                  aria-selected={toolTab === id} aria-controls={`${id}-panel`} onClick={() => selectToolTab(id)}>
                  {label}
                </button>
              ))}
            </div>
            <output className="gold-balance" aria-label="Or disponible"><Icon name="coin" />{stats.gold}</output>
          </div>
          <p className="panel-hint" role="status">{locked ? tierCleared ? 'Palier terminé. Continuez au palier suivant pour construire.' : ended ? 'Partie terminée. Rejouez pour construire.' : 'Construction et shop disponibles entre les vagues' : 'Préparez votre défense avant la vague.'}</p>
          <div id="construction-panel" role="tabpanel" aria-labelledby="construction-tab" hidden={toolTab !== 'construction'}>
            <div className="tool-picker" role="group" aria-label="Outil de construction">
              <button type="button" className="select-tool" aria-pressed={constructionTool === 'select' && !moving} onClick={() => chooseConstructionTool('select')}>
                <Icon name="cursor" /> Sélection <kbd>Échap</kbd>
              </button>
              <button type="button" disabled={locked} aria-pressed={constructionTool === 'place'} onClick={() => chooseConstructionTool('place')}>
                <TerrainIcon type="wall" /> Mur <span className="build-cost">{ECONOMY.wallCost} or</span>
              </button>
              <button type="button" disabled={locked} aria-pressed={constructionTool === 'remove'} onClick={() => chooseConstructionTool('remove')}><Icon name="remove" size={16} /> Retirer</button>
            </div>
            <p className="structure-counts">
              <span className={counts.walls >= LIMITS.walls ? 'full' : undefined}>Murs <b>{counts.walls} / {LIMITS.walls}</b></span>
              <span className={counts.towers >= stats.towerLimit ? 'full' : undefined}>Tours <b>{counts.towers} / {stats.towerLimit}</b></span>
            </p>
            <div className="tower-picker" role="group" aria-label="Type de tour">
              {TOWER_KINDS.map((kind) => {
                const tower = TOWERS[kind];
                return (
                  <button className={`tower-option tower-${kind}`} key={kind} type="button" disabled={locked} aria-pressed={constructionTool === kind}
                    onClick={() => chooseConstructionTool(kind)}>
                    <TowerIcon kind={kind} />
                    <span className="tower-copy">
                      <strong>{TOWER_LABELS[kind]}<span className="build-cost"><Icon name="coin" size={14} />{ECONOMY.towerCost} or</span></strong>
                      <small>
                        {format.format(tower.range)} cases · {plural(tower.damage, 'dégât')} ·{' '}
                        {'targets' in tower && <>{tower.targets} {tower.targets > 1 ? 'cibles' : 'cible'} · </>}
                        {format.format(tower.shotsPerSecond)} tir/s
                      </small>
                      {kind === 'freeze' && <small>−{TOWERS.freeze.slowFraction * 100} % de vitesse, {TOWERS.freeze.slowSeconds} s · non cumulable</small>}
                      {kind === 'short' && <small>Touche toutes les cibles à portée</small>}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="panel-hint">L’outil reste actif après une pose · Échap pour revenir à la sélection. Retirer ou clic droit · Mur +{ECONOMY.wallRefund} or · Tour +{TOWER_REFUND} or (améliorations non remboursées).</p>
          </div>
          <div id="shop-panel" role="tabpanel" aria-labelledby="shop-tab" hidden={toolTab !== 'shop'}>
            <div className="shop-list" role="group" aria-label="Articles du shop">
              <button className="secondary shop-action" type="button" disabled={locked} aria-pressed={rockToolSelected}
                onClick={() => setRockToolSelected(!rockToolSelected)}>
                <TerrainIcon type="ruin" />
                <span className="shop-copy">
                  <strong>Démolir une ruine</strong>
                  <small>Sans limite · ciblez la ruine sur la carte</small>
                </span>
                <span className="build-cost">{ECONOMY.rockRemovalCost} or</span>
              </button>
              <button className="secondary shop-action" type="button" disabled={world.previewBuy('towerSlot') !== 'ok'} onClick={buyTowerSlot}>
                <span className="shop-copy">
                  <strong>Emplacement de tour</strong>
                  <small>Tours max {stats.towerLimit}{stats.shopStock.towerSlot > 0 && ` → ${stats.towerLimit + 1}`}</small>
                  <small className={stats.shopStock.towerSlot === 0 ? 'sold-out' : undefined}>
                    {stats.shopStock.towerSlot === 0 ? 'Épuisé jusqu’au prochain palier' : `Stock ${stats.shopStock.towerSlot} / ${SHOP.towerSlot.stock} sur ce palier`}
                  </small>
                </span>
                <span className="build-cost">{SHOP.towerSlot.cost} or</span>
              </button>
            </div>
            <p className="panel-hint">{rockToolSelected
              ? 'Sélectionnez la ruine à démolir sur la carte.'
              : `Shop ouvert entre les vagues. Chaque palier remet le stock d’emplacements à ${SHOP.towerSlot.stock}, sans cumul.`}</p>
          </div>
          <div className="route-stat"><Icon name="route" /><span>Longueur du trajet</span><strong>{distance} <small>cases</small></strong>
            {distance !== baseDistance && <span className="route-delta">{distance > baseDistance ? '+' : ''}{distance - baseDistance}</span>}
          </div>
        </section>
      </aside>
      </main>
    </div>
  );
}

/** A toggle panel that closes on Escape (before the board's own Escape handling) or a click outside. */
function useDropdown() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      setOpen(false);
      root.current?.querySelector<HTMLButtonElement>('.wave-menu-toggle')?.focus();
    }
    document.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  return { open, setOpen, root };
}

function StatsDialog({ world, wave, waveInProgress, onSelect }: { world: MazeWorld; wave: number; waveInProgress: boolean; onSelect: (cell: number) => void }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  const towers = world.towerViews().sort((a, b) => b.damageTotal - a.damageTotal || b.damageWave - a.damageWave);
  const total = towers.reduce((sum, tower) => sum + tower.damageTotal, 0);
  const waveTotal = towers.reduce((sum, tower) => sum + tower.damageWave, 0);
  const waveLabel = wave === 0 ? 'Dernière vague' : waveInProgress ? `Vague ${wave} (en cours)` : `Vague ${wave}`;
  const amount = (value: number) => format.format(Math.round(value));
  const share = (value: number) => (total > 0 ? Math.round((value / total) * 100) : 0);

  return (
    <>
      <button type="button" className="secondary wave-menu-toggle" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Icon name="table" size={15} /> Stats
      </button>
      <dialog ref={dialog} className="stats-dialog" aria-labelledby="stats-title" onClose={() => setOpen(false)}
        onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation(); }}
        onClick={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
        {open && <div className="stats-body">
          <header className="stats-head">
            <h2 id="stats-title">Statistiques des tours</h2>
            <button type="button" className="inspector-close" onClick={() => setOpen(false)} aria-label="Fermer les statistiques">
              <Icon name="close" size={16} />
            </button>
          </header>
          {towers.length === 0
            ? <p className="panel-hint">Aucune tour posée. Choisissez-en une dans le menu Construction.</p>
            : <div className="stats-scroll">
              <table className="stats-table">
                <caption className="sr-only">Dégâts utiles de chaque tour, de la plus efficace à la moins efficace</caption>
                <thead>
                  <tr>
                    <th scope="col">Tour</th>
                    <th scope="col">Case</th>
                    <th scope="col" className="num">{waveLabel}</th>
                    <th scope="col" className="num">Total</th>
                    <th scope="col" className="share-col">Part du total</th>
                  </tr>
                </thead>
                <tbody>
                  {towers.map((tower) => {
                    const { x, y } = cellPoint(world.map, tower.cell);
                    return (
                      <tr key={tower.cell} className={`tower-${tower.kind}`}>
                        <th scope="row">
                          <button type="button" className="tower-row-select" onClick={() => { setOpen(false); onSelect(tower.cell); }}>
                            <TowerIcon kind={tower.kind} />{TOWER_LABELS[tower.kind]}
                          </button>
                        </th>
                        <td className="cell-pos">{x + 1}, {y + 1}</td>
                        <td className="num">{wave === 0 ? '—' : amount(tower.damageWave)}</td>
                        <td className="num">{amount(tower.damageTotal)}</td>
                        <td className="share-col">
                          <div className="share-cell">
                            <span className="share-bar" aria-hidden="true"><span style={{ width: `${share(tower.damageTotal)}%` }} /></span>
                            <span className="share-value">{share(tower.damageTotal)} %</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row" colSpan={2}>Toutes les tours</th>
                    <td className="num">{wave === 0 ? '—' : amount(waveTotal)}</td>
                    <td className="num">{amount(total)}</td>
                    <td className="share-col" />
                  </tr>
                </tfoot>
              </table>
            </div>}
          <p className="stats-note">Dégâts utiles uniquement : les dégâts en trop sur un monstre éliminé ne comptent pas. Cliquez sur une tour pour l’afficher sur la carte.</p>
        </div>}
      </dialog>
    </>
  );
}

function WaveMenu({ stats, waveInProgress }: { stats: RunStats; waveInProgress: boolean }) {
  const { open, setOpen, root } = useDropdown();

  return (
    <div className="wave-menu" ref={root}>
      <button type="button" className="secondary wave-menu-toggle" aria-expanded={open} aria-controls="wave-menu-panel" onClick={() => setOpen(!open)}>
        Vagues <Icon name="chevron" size={14} />
      </button>
      {open && <div className="wave-menu-panel" id="wave-menu-panel">
        {(waveInProgress || stats.wave > 0) && <dl className="wave-tally" aria-label={`Bilan de la vague ${stats.wave}`}>
          <div><dt>Vague {stats.wave}</dt><dd>{waveInProgress ? 'en cours' : 'terminée'}</dd></div>
          <div><dt>Éliminations</dt><dd>{stats.waveTally.kills}</dd></div>
          <div><dt>Sorties</dt><dd>{stats.waveTally.exits}</dd></div>
          <div><dt>Bilan vies</dt><dd>{signed(stats.waveTally.livesGained - stats.waveTally.livesLost)}</dd></div>
        </dl>}
        {stats.tier > 1 && <p className="wave-tier">Palier {stats.tier} : PV des monstres {hpFactorLabel(stats.tier)}, réapparitions comprises.</p>}
        <p className="wave-rewards">+{ECONOMY.waveReward} or par vague terminée, aucune prime d’or par élimination.</p>
        <ol className="wave-list" aria-label="Programme des vagues">
          {WAVES.map((wave, index) => {
            const inProgress = waveInProgress && stats.wave === index + 1;
            const done = index < tierCompleted(stats);
            return (
              <li className={`wave-option${done ? ' is-done' : ''}`} key={index} aria-current={inProgress ? 'step' : undefined}>
                <span className="wave-number">{done ? '✓' : index + 1}</span>
                <span className="wave-description">
                  <strong>{wave.groups.map(group => `${groupLabel(group)} × ${group.count}`).join(' + ')}</strong>
                  {wave.groups.map((group, g) => <small key={g}><MonsterIcon species={group.species} />{groupLabel(group)} : {groupStats(group, stats.tier)}</small>)}
                </span>
              </li>
            );
          })}
        </ol>
        <p className="lives-rule">{LIVES_RULE}</p>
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

function rate(value: number): string {
  return format.format(Math.round(value * 100) / 100);
}

function Inspector({ world, structure, cell, locked, moving, wave, waveInProgress, anchor, onClose, onUpgrade, onMove, onSell }: InspectorProps) {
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
    title = <h3 id="inspector-title" className="inspector-title"><TerrainIcon type="wall" />Mur</h3>;
    body = <><p className="panel-hint">Bloque le passage sans attaquer.</p>{actions}</>;
  } else {
    const { kind, levels } = structure;
    const stats = towerStats(TOWERS[kind], levels);
    const next: Record<UpgradeTrack, ReturnType<typeof towerStats>> = {
      damage: towerStats(TOWERS[kind], { ...levels, damage: levels.damage + 1 }),
      speed: towerStats(TOWERS[kind], { ...levels, speed: levels.speed + 1 }),
    };
    title = <h3 id="inspector-title" className={`inspector-title tower-${kind}`}><TowerIcon kind={kind} />{TOWER_LABELS[kind]}</h3>;
    body = (
      <>
        <dl className="damage-recap" aria-label="Dégâts infligés par cette tour">
          <div>
            <dt>{wave === 0 ? 'Dégâts, vague' : waveInProgress ? `Dégâts, vague ${wave} (en cours)` : `Dégâts, vague ${wave}`}</dt>
            <dd>{wave === 0 ? '—' : format.format(Math.round(structure.damageWave))}</dd>
          </div>
          <div><dt>Dégâts au total</dt><dd>{format.format(Math.round(structure.damageTotal))}</dd></div>
        </dl>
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
    <section className={`inspector-popover${toRight ? ' from-left' : ' from-right'}`} style={position} aria-labelledby="inspector-title">
      <div className="inspector-head">
        {title}
        <button type="button" className="inspector-close" onClick={onClose} aria-label="Fermer l’inspecteur" title="Fermer (Échap)">
          <Icon name="close" size={14} />
        </button>
      </div>
      {body}
    </section>
  );
}
