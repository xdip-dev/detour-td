import { BLINK, CHARGE, MODIFIERS, SPECIES, waveRoster, WAVES } from '../game/config';
import type { ModifierId, ModifierRef, MonsterSpec, RosterEntry, SpeciesId } from '../game/config';
import { monsterStats, resolveModifier } from '../game/monster';
import type { AbilityText, Texts } from './i18n/fr';
import { useTexts } from './i18n/LocaleProvider';

export function MonsterIcon({ species }: { species: SpeciesId }) {
  return <span className="monster-icon" aria-hidden="true" style={{ backgroundImage: `url(sprites/${species}.png)` }} />;
}

// How a power other than the default reads: a factor (×4) or an addition (+2).
const MODIFIER_SIGNS: Record<ModifierId, '×' | '+'> = { armored: '+', elite: '×', swift: '×' };

function abilityText(t: Texts, species: SpeciesId): AbilityText | undefined {
  const { archetype } = SPECIES[species];
  return archetype === 'walker' ? undefined : t.abilities(BLINK)[archetype];
}

function modifierLabel(t: Texts, ref: ModifierRef): string {
  const { id, power } = resolveModifier(ref);
  const name = t.modifiers[id];
  return power === MODIFIERS[id].power ? name : `${name} ${MODIFIER_SIGNS[id]}${t.number(power)}`;
}

function specLabel(t: Texts, { species, modifiers = [] }: MonsterSpec): string {
  return t.monsterGroup(t.species[species].many, modifiers.map(ref => modifierLabel(t, ref)));
}

function rosterLabel(t: Texts, entry: RosterEntry): string {
  return `${specLabel(t, entry)} ×${entry.count}`;
}

function speedLabel(t: Texts, spec: MonsterSpec, speed: number, speedFactor: number): string {
  switch (SPECIES[spec.species].archetype) {
    case 'charger':
      return t.chargerSpeed(speed, CHARGE.maxCellsPerSecond * speedFactor, CHARGE.speedPerCell * speedFactor);
    case 'blinker': return t.blinkerSpeed(speed);
    case 'walker': return t.walkSpeed(speed);
  }
}

function statsLabel(t: Texts, spec: MonsterSpec, tier: number): string {
  const { hp, cellsPerSecond: speed, speedFactor, armor, lives } = monsterStats(spec, tier);
  return [t.monsterHp(hp), speedLabel(t, spec, speed, speedFactor), ...(armor > 0 ? [t.monsterArmor(armor)] : []), t.monsterLives(lives)].join(', ');
}

/** A wave of the program: one line per kind of monster, with its values on the palier being played. */
export function WaveDescription({ wave, tier }: { wave: number; tier: number }) {
  const t = useTexts();
  const roster = waveRoster(WAVES[wave]);
  return (
    <span className="wave-description">
      <strong>{roster.map(entry => rosterLabel(t, entry)).join(' + ')}</strong>
      {roster.map((entry, i) => {
        const text = abilityText(t, entry.species);
        return (
          <span key={i} className="wave-monster">
            <MonsterIcon species={entry.species} />
            <span>
              <small>{t.monsterLine(specLabel(t, entry), statsLabel(t, entry, tier))}</small>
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
  return WAVES[wave] ? waveRoster(WAVES[wave]).filter(entry => SPECIES[entry.species].archetype !== 'walker') : [];
}

/** Presents the special monsters of the wave to come: in full the first time, as a reminder afterwards. */
export function WaveAnnouncement({ wave, tier }: { wave: number; tier: number }) {
  const t = useTexts();
  return (
    <section className="wave-announcement" aria-label={t.announcement(wave + 1)}>
      {announcedMonsters(wave).map((entry) => {
        const { one } = t.species[entry.species];
        const { rule, tip, reminder } = abilityText(t, entry.species)!;
        return isDiscovery(entry.species, wave, tier)
          ? <div key={entry.species} className="announced-monster is-new">
            <MonsterIcon species={entry.species} />
            <div>
              <strong>{t.waveName(wave + 1)} · <em>{t.newMonster}</em> · {one} ×{entry.count}</strong>
              <p>{rule}</p>
              <p className="announced-tip">{tip}</p>
            </div>
          </div>
          : <p key={entry.species} className="announced-monster">
            <MonsterIcon species={entry.species} />
            <span><strong>{rosterLabel(t, entry)}</strong> · {reminder}</span>
          </p>;
      })}
    </section>
  );
}
