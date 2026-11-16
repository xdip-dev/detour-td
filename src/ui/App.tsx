import { useState } from 'react';
import type { FormEvent } from 'react';
import { DEFAULT_SEED, GENERATOR_VERSION, MONSTERS, TOWERS, WAVES } from '../game/config';
import type { MonsterKind, TowerKind } from '../game/config';
import { generateMap } from '../game/generation';
import { MazeWorld } from '../game/world';
import type { EditResult } from '../game/world';
import { Icon } from './Icon';
import { MazeBoard } from './MazeBoard';
import type { BuildTool } from '../rendering/mazeScene';

const SEED_LIMIT = 60;
const DEFAULT_HINT = 'Placez des tours près du trajet, puis lancez la première vague.';
const TOWER_LABELS: Record<TowerKind, string> = { short: 'Courte portée', dual: 'Double tir', long: 'Longue portée' };
const TOWER_KINDS: readonly TowerKind[] = ['short', 'dual', 'long'];
const MONSTER_LABELS: Record<MonsterKind, string> = { heavy: 'Lourds', standard: 'Standards', fast: 'Rapides' };
const format = new Intl.NumberFormat('fr-FR');
const EDIT_FEEDBACK: Record<Exclude<EditResult, 'ok'>, string> = {
  bounds: 'Cette case est hors de la carte.',
  terrain: 'Cette case contient un rocher.',
  waypoint: 'Le départ, les balises et la sortie doivent rester libres.',
  occupied: 'Il y a déjà une construction sur cette case.',
  empty: 'Il n’y a rien à retirer sur cette case.',
  enemy: 'Un monstre occupe cette case ou s’y dirige.',
  route: 'Cette construction couperait le trajet obligatoire.',
  stranded: 'Cette construction coincerait un monstre déjà en route.',
};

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
          <p>Construisez le détour et défendez-le. Les monstres doivent franchir les trois balises dans l’ordre.</p>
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
  const [tool, setTool] = useState<BuildTool>('short');
  const [showRoute, setShowRoute] = useState(true);
  const [paused, setPaused] = useState(false);
  const [stats, setStats] = useState(() => world.stats());
  const [status, setStatus] = useState({ text: hint, invalid: hint !== DEFAULT_HINT });
  const [baseDistance] = useState(world.navigation.distance);
  const distance = world.navigation.distance;
  const { map } = world;
  const waveInProgress = stats.active + stats.waiting > 0;
  const nextWave = WAVES[stats.wave];

  function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = draft.trim();
    if (!value) {
      setStatus({ text: 'Saisissez une seed ou tirez-en une au hasard.', invalid: true });
      return;
    }
    onGenerate(value);
  }

  function randomSeed() {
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

  function edit(mode: BuildTool, cell: number) {
    const before = world.navigation.distance;
    const removedTower = mode === 'remove' && world.towerAt(cell);
    const result = mode === 'remove'
      ? world.dispatch({ type: 'remove', cell })
      : world.dispatch({ type: 'place', cell, tower: mode === 'place' ? undefined : mode });
    const change = world.navigation.distance - before;
    const action = mode === 'remove' ? (removedTower ? 'Tour retirée.' : 'Mur retiré.')
      : mode === 'place' ? 'Mur posé.' : 'Tour posée.';
    const delta = change === 0 ? '' : ` Trajet : ${change > 0 ? '+' : '−'}${Math.abs(change)} cases.`;
    setStatus({ text: result === 'ok' ? action + delta : EDIT_FEEDBACK[result], invalid: result !== 'ok' });
  }

  function launchWave() {
    if (!nextWave || !world.dispatch({ type: 'start-wave' })) return;
    setStats(world.stats());
    setPaused(false);
    setStatus({
      text: `Vague ${stats.wave + 1} lancée. ${nextWave.count} monstres se dirigent vers la première balise.`,
      invalid: false,
    });
  }

  function restartWaves() {
    world.dispatch({ type: 'restart-waves' });
    setStats(world.stats());
    setPaused(false);
    setStatus({ text: 'Vague 1 relancée. Vos constructions sont en place.', invalid: false });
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
        <MazeBoard world={world} tool={tool} showRoute={showRoute} paused={paused} onEdit={edit} onStats={setStats} />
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
          <Icon name="hint" size={16} /><span>{status.text}</span>
        </div>
      </section>

      <aside className="sidebar surface" aria-label="Commandes du labyrinthe">
        <section className="tool-panel">
          <div className="panel-heading"><span className="section-index">01</span><h2>Génération</h2><span className="version-tag">V{map.version}</span></div>
          <form onSubmit={generate}>
            <label htmlFor="seed">Seed de la carte</label>
            <div className="seed-row">
              <input id="seed" type="text" value={draft} maxLength={SEED_LIMIT} spellCheck={false} autoComplete="off" onChange={(event) => setDraft(event.target.value)} />
              <button type="button" className="icon-btn" onClick={randomSeed} title="Seed aléatoire" aria-label="Seed aléatoire"><Icon name="random" /></button>
              <button type="button" className="icon-btn" onClick={copySeed} title="Copier le lien de la carte" aria-label="Copier le lien de la carte"><Icon name="link" /></button>
            </div>
            <button className="secondary generate" type="submit">Générer la carte <Icon name="arrow" size={16} /></button>
          </form>
        </section>

        <section className="tool-panel">
          <div className="panel-heading"><span className="section-index">02</span><h2>Construction</h2></div>
          <div className="tower-picker" role="group" aria-label="Type de tour">
            {TOWER_KINDS.map((kind) => {
              const tower = TOWERS[kind];
              return (
                <button className={`tower-option tower-${kind}`} key={kind} type="button" aria-pressed={tool === kind}
                  onClick={() => setTool(kind)}>
                  <span className="tower-swatch" />
                  <span className="tower-copy">
                    <strong>{TOWER_LABELS[kind]}</strong>
                    <small>{tower.range} cases · {tower.damage} dégâts · {tower.targets} {tower.targets > 1 ? 'cibles' : 'cible'} · {format.format(tower.shotsPerSecond)} tir/s</small>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="tool-picker" role="group" aria-label="Outil de construction">
            <button type="button" aria-pressed={tool === 'place'} onClick={() => setTool('place')}><Icon name="block" size={16} /> Mur</button>
            <button type="button" aria-pressed={tool === 'remove'} onClick={() => setTool('remove')}><Icon name="remove" size={16} /> Retirer</button>
          </div>
          <p className="panel-hint">Survolez la carte pour voir la portée. Un clic droit retire une construction.</p>
          <div className="route-stat"><span>Longueur du trajet</span><strong>{distance} <small>cases</small></strong>
            {distance !== baseDistance && <span className="route-delta">{distance > baseDistance ? '+' : ''}{distance - baseDistance}</span>}
          </div>
        </section>

        <section className="tool-panel">
          <div className="panel-heading">
            <span className="section-index">03</span><h2>Vagues</h2>
            <button type="button" className="secondary restart-waves" onClick={restartWaves} disabled={stats.wave === 0}
              title="Repartir de la vague 1 en gardant les constructions">
              <Icon name="restart" size={15} /> Relancer
            </button>
          </div>
          <div className="simulation-actions">
            <button type="button" className="primary" onClick={launchWave} disabled={waveInProgress || !nextWave}>
              <Icon name="play" size={16} />
              {waveInProgress ? `Vague ${stats.wave} en cours` : nextWave ? `Lancer la vague ${stats.wave + 1}` : 'Vagues terminées'}
            </button>
            <button type="button" className="icon-btn pause" onClick={() => setPaused(!paused)} disabled={!waveInProgress}
              title={paused ? 'Reprendre' : 'Mettre en pause'} aria-label={paused ? 'Reprendre' : 'Mettre en pause'}>
              <Icon name={paused ? 'play' : 'pause'} />
            </button>
          </div>
          <ol className="wave-list" aria-label="Programme des vagues">
            {WAVES.map((wave, index) => {
              const monster = MONSTERS[wave.monster];
              const inProgress = waveInProgress && stats.wave === index + 1;
              return (
                <li className={`wave-option monster-${wave.monster}`} key={wave.monster} aria-current={inProgress ? 'step' : undefined}>
                  <span className="tower-swatch" />
                  <span className="wave-description">
                    <strong>{index + 1}. {MONSTER_LABELS[wave.monster]} × {wave.count}</strong>
                    <small>{monster.hp} PV · {monster.cellsPerSecond} cases/s · {wave.spacing} {wave.spacing === 1 ? 'case' : 'cases'} d’écart</small>
                  </span>
                </li>
              );
            })}
          </ol>
          <div className="run-stats">
            <div><strong>{stats.active + stats.waiting}</strong><span>Restants</span></div>
            <div><strong>{stats.killed}</strong><span>Éliminés</span></div>
            <div><strong>{stats.finished}</strong><span>À la sortie</span></div>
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
