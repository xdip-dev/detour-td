import { useState } from 'react';
import type { FormEvent } from 'react';
import { DEFAULT_SEED, GENERATOR_VERSION, SIMULATION } from '../game/config';
import { generateMap } from '../game/generation';
import { MazeWorld } from '../game/world';
import type { EditResult, EditTool } from '../game/world';
import { Icon } from './Icon';
import { MazeBoard } from './MazeBoard';

const SEED_LIMIT = 60;
const DEFAULT_HINT = 'Placez un mur ou lancez les monstres pour tester le trajet.';
const EDIT_FEEDBACK: Record<Exclude<EditResult, 'ok'>, string> = {
  bounds: 'Cette case est hors de la carte.',
  terrain: 'Cette case contient un rocher.',
  waypoint: 'Le départ, les balises et la sortie doivent rester libres.',
  occupied: 'Il y a déjà un mur sur cette case.',
  empty: 'Il n’y a pas de mur à retirer sur cette case.',
  enemy: 'Un monstre occupe cette case ou s’y dirige.',
  route: 'Ce mur couperait le trajet obligatoire.',
  stranded: 'Ce mur coincerait un monstre déjà en route.',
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
          <div className="prototype-tag"><span /> Prototype <b>01</b></div>
        </div>
      </header>
      <main className="page">
        <div className="intro">
          <div className="eyebrow"><span /> Terrain d’essai</div>
          <h1>Le labyrinthe<span>.</span></h1>
          <p>Construisez le détour. Les monstres doivent passer par les trois balises, dans l’ordre, avant de sortir.</p>
        </div>
        <Workbench key={session.serial} seed={session.seed} hint={session.hint} onGenerate={generate} />
        <footer className="footer">
          <span>Dynamic TD</span><span>Milestone 01 <span className="footer-dot">·</span> Moteur de labyrinthe</span>
        </footer>
      </main>
    </>
  );
}

function Workbench({ seed, hint, onGenerate }: { seed: string; hint: string; onGenerate: (seed: string) => void }) {
  const [world] = useState(() => new MazeWorld(generateMap(seed)));
  const [draft, setDraft] = useState(seed);
  const [tool, setTool] = useState<EditTool>('place');
  const [showRoute, setShowRoute] = useState(true);
  const [paused, setPaused] = useState(false);
  const [stats, setStats] = useState(() => world.stats());
  const [status, setStatus] = useState({ text: hint, invalid: hint !== DEFAULT_HINT });
  const [baseDistance] = useState(world.navigation.distance);
  const distance = world.navigation.distance;
  const { map } = world;
  const active = stats.active + stats.waiting;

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

  function edit(mode: EditTool, cell: number) {
    const before = world.navigation.distance;
    const result = world.dispatch({ type: mode, cell });
    const change = world.navigation.distance - before;
    const action = mode === 'place' ? 'Mur posé.' : 'Mur retiré.';
    const delta = change === 0 ? '' : ` Trajet : ${change > 0 ? '+' : '−'}${Math.abs(change)} cases.`;
    setStatus({ text: result === 'ok' ? action + delta : EDIT_FEEDBACK[result], invalid: result !== 'ok' });
  }

  function send() {
    const count = world.dispatch({ type: 'send' });
    setStats(world.stats());
    setPaused(false);
    setStatus({
      text: count === 0 ? 'La carte est pleine. Attendez quelques arrivées.'
        : count === 1 ? 'Un monstre part vers la balise 1.' : `${count} monstres partent vers la balise 1.`,
      invalid: count === 0,
    });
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
          <div className="tool-picker" role="group" aria-label="Outil de construction">
            <button type="button" aria-pressed={tool === 'place'} onClick={() => setTool('place')}><Icon name="block" size={16} /> Poser</button>
            <button type="button" aria-pressed={tool === 'remove'} onClick={() => setTool('remove')}><Icon name="remove" size={16} /> Retirer</button>
          </div>
          <p className="panel-hint">Cliquez sur une case pour appliquer l’outil. Un clic droit retire aussi un mur.</p>
          <div className="route-stat"><span>Longueur du trajet</span><strong>{distance} <small>cases</small></strong>
            {distance !== baseDistance && <span className="route-delta">{distance > baseDistance ? '+' : ''}{distance - baseDistance}</span>}
          </div>
        </section>

        <section className="tool-panel">
          <div className="panel-heading"><span className="section-index">03</span><h2>Simulation</h2></div>
          <div className="simulation-actions">
            <button type="button" className="primary" onClick={send}><Icon name="play" size={16} /> Lancer {SIMULATION.batchSize} monstres</button>
            <button type="button" className="icon-btn pause" onClick={() => setPaused(!paused)} disabled={active === 0}
              title={paused ? 'Reprendre' : 'Mettre en pause'} aria-label={paused ? 'Reprendre' : 'Mettre en pause'}>
              <Icon name={paused ? 'play' : 'pause'} />
            </button>
          </div>
          <div className="run-stats">
            <div><strong>{active}</strong><span>{paused && active > 0 ? 'En pause' : 'En cours'}</span></div>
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
