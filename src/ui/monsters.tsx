import { BLINK, CHARGE, MODIFIERS, SPECIES, waveRoster, WAVES } from '../game/config';
import type { ArchetypeId, ModifierId, ModifierRef, MonsterSpec, RosterEntry, SpeciesId } from '../game/config';
import { monsterStats, resolveModifier } from '../game/monster';
import { format, plural, rate } from './format';

export function MonsterIcon({ species }: { species: SpeciesId }) {
  return <span className="monster-icon" aria-hidden="true" style={{ backgroundImage: `url(sprites/${species}.png)` }} />;
}

const SPECIES_LABELS: Record<SpeciesId, { one: string; many: string }> = {
  heavy: { one: 'Lourd', many: 'Lourds' },
  standard: { one: 'Standard', many: 'Standards' },
  fast: { one: 'Rapide', many: 'Rapides' },
  tank: { one: 'Tank', many: 'Tanks' },
  brute: { one: 'Brute', many: 'Brutes' },
  boss: { one: 'Boss', many: 'Boss' },
  charger: { one: 'Charger', many: 'Chargers' },
  blinker: { one: 'Blinker', many: 'Blinkers' },
};
// `sign` tells how a power other than the default reads: a factor (×4) or an addition (+2).
const MODIFIER_LABELS: Record<ModifierId, { name: string; sign: '×' | '+' }> = {
  armored: { name: 'blindés', sign: '+' },
  elite: { name: 'élites', sign: '×' },
  swift: { name: 'véloces', sign: '×' },
};

interface AbilityText {
  readonly rule: string;
  readonly tip: string;
  /** The rule in a few words, once the monster is known. */
  readonly reminder: string;
  /** What the wave menu adds to the rule. */
  readonly detail?: string;
}

/** How each behavior is explained to the player; a walker needs no explanation. */
const ABILITY_TEXT: Record<Exclude<ArchetypeId, 'walker'>, AbilityText> = {
  charger: {
    rule: 'Il accélère en ligne droite. Chaque virage lui fait perdre son élan.',
    tip: 'Essayez de le faire tourner devant vos tours.',
    reminder: 'Accélération en ligne droite',
  },
  blinker: {
    rule: `S’il survit à un coup qui le blesse, il se téléporte jusqu’à ${BLINK.cells} cases plus loin sur le trajet. Recharge de ${format.format(BLINK.cooldownSeconds)} s.`,
    tip: 'Couvrez sa zone d’arrivée avec une deuxième tour.',
    reminder: 'Saut après un impact',
    detail: 'Le saut s’arrête à la prochaine balise.',
  },
};

function abilityText(species: SpeciesId): AbilityText | undefined {
  const { archetype } = SPECIES[species];
  return archetype === 'walker' ? undefined : ABILITY_TEXT[archetype];
}

function modifierLabel(ref: ModifierRef): string {
  const { id, power } = resolveModifier(ref);
  const { name, sign } = MODIFIER_LABELS[id];
  return power === MODIFIERS[id].power ? name : `${name} ${sign}${format.format(power)}`;
}

function specLabel({ species, modifiers = [] }: MonsterSpec): string {
  return [SPECIES_LABELS[species].many, ...modifiers.map(modifierLabel)].join(' ');
}

function rosterLabel(entry: RosterEntry): string {
  return `${specLabel(entry)} ×${entry.count}`;
}

/** French agrees with the number itself: 1,8 case/s but 2 cases/s. */
function cellsPerSecond(value: number): string {
  return `${rate(value)} case${value >= 2 ? 's' : ''}/s`;
}

function speedLabel(spec: MonsterSpec, speed: number, speedFactor: number): string {
  switch (SPECIES[spec.species].archetype) {
    case 'charger':
      return `${rate(speed)} à ${cellsPerSecond(CHARGE.maxCellsPerSecond * speedFactor)} (+${rate(CHARGE.speedPerCell * speedFactor)} par case en ligne droite)`;
    case 'blinker': return `marche ${cellsPerSecond(speed)}`;
    case 'walker': return cellsPerSecond(speed);
  }
}

function statsLabel(spec: MonsterSpec, tier: number): string {
  const { hp, cellsPerSecond: speed, speedFactor, armor, lives } = monsterStats(spec, tier);
  return [`${hp} PV`, speedLabel(spec, speed, speedFactor), ...(armor > 0 ? [`armure ${armor}`] : []), plural(lives, 'vie')].join(', ');
}

/** A wave of the program: one line per kind of monster, with its values on the palier being played. */
export function WaveDescription({ wave, tier }: { wave: number; tier: number }) {
  const roster = waveRoster(WAVES[wave]);
  return (
    <span className="wave-description">
      <strong>{roster.map(rosterLabel).join(' + ')}</strong>
      {roster.map((entry, i) => {
        const text = abilityText(entry.species);
        return (
          <span key={i} className="wave-monster">
            <MonsterIcon species={entry.species} />
            <span>
              <small>{specLabel(entry)} : {statsLabel(entry, tier)}</small>
              {text && <small className="wave-ability">{text.rule} {text.detail}</small>}
            </span>
          </span>
        );
      })}
    </span>
  );
}

/** Whether `wave` (from 0) is the first of the whole run to bring this species. */
function isDiscovery(species: SpeciesId, wave: number, tier: number): boolean {
  return tier === 1 && !WAVES.slice(0, wave).some(earlier => waveRoster(earlier).some(entry => entry.species === species));
}

/** Species of a wave (from 0) whose behavior the player should prepare for. */
export function announcedMonsters(wave: number): RosterEntry[] {
  return WAVES[wave] ? waveRoster(WAVES[wave]).filter(entry => abilityText(entry.species)) : [];
}

/** Presents the special monsters of the wave to come: in full the first time, as a reminder afterwards. */
export function WaveAnnouncement({ wave, tier }: { wave: number; tier: number }) {
  return (
    <section className="wave-announcement" aria-label={`Annonce de la vague ${wave + 1}`}>
      {announcedMonsters(wave).map((entry) => {
        const { one } = SPECIES_LABELS[entry.species];
        const { rule, tip, reminder } = abilityText(entry.species)!;
        return isDiscovery(entry.species, wave, tier)
          ? <div key={entry.species} className="announced-monster is-new">
            <MonsterIcon species={entry.species} />
            <div>
              <strong>Vague {wave + 1} · <em>Nouveau monstre</em> · {one} ×{entry.count}</strong>
              <p>{rule}</p>
              <p className="announced-tip">{tip}</p>
            </div>
          </div>
          : <p key={entry.species} className="announced-monster">
            <MonsterIcon species={entry.species} />
            <span><strong>{rosterLabel(entry)}</strong> · {reminder}</span>
          </p>;
      })}
    </section>
  );
}
