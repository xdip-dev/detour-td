import { describe, expect, it } from 'vitest';
import { TOWERS, towerStats, WAVES, waveReward, waveRoster, waveSchedule } from '../src/game/config';
import type { SpeciesId, TowerKind, Wave } from '../src/game/config';
import { monsterStats, respawnHp } from '../src/game/monster';

// Balance checks of the real program from docs/PRD_BLINKER_CHARGER.md: they spell its values out
// and break on purpose when it is retuned. The rules are tested elsewhere on their own waves.
describe('program of the eight waves', () => {
  const spawns = (wave: number) => waveSchedule(WAVES[wave - 1]).map(({ species, tick }) => [tick, species]);
  const every = (ticks: number, species: SpeciesId[]) => species.map((id, i) => [i * ticks, id]);

  // Controls of docs/PRD_EQUILIBRAGE_PALIERS.md, spelled out like the rest of this file.
  it('has the planned health, rewards and damage on the first paliers', () => {
    const paliers = [1, 2, 3, 4, 5];
    expect(paliers.map(tier => monsterStats({ species: 'standard' }, tier).hp)).toEqual([250, 650, 1300, 2600, 5200]);
    expect(paliers.map(waveReward)).toEqual([25, 43, 72, 123, 209]);
    const damage = (kind: TowerKind) => Array.from({ length: 9 }, (_, level) => towerStats(TOWERS[kind], { damage: level, speed: 0 }).damage);
    expect(damage('freeze')).toEqual([20, 24, 29, 35, 41, 50, 60, 72, 86]);
    for (const kind of ['short', 'dual'] as const) expect(damage(kind)).toEqual([30, 36, 43, 52, 62, 75, 90, 107, 129]);
    expect(damage('long')).toEqual([60, 72, 86, 104, 124, 149, 179, 215, 258]);
  });

  it('keeps 82 monsters per palier, in waves of the planned size', () => {
    expect(WAVES.map(wave => waveSchedule(wave).length)).toEqual([8, 12, 10, 8, 8, 32, 3, 1]);
  });

  it('opens waves 3 and 4 with the new monster, every rank in place', () => {
    const [c, h, b, t] = ['charger', 'heavy', 'blinker', 'tank'] as const;
    expect(spawns(3)).toEqual(every(45, [c, h, h, c, h, h, c, h, h, c]));
    expect(spawns(4)).toEqual(every(45, [b, t, t, t, b, t, t, t]));
  });

  it('interleaves the 32 monsters of wave 6, earlier groups first on equal ticks', () => {
    const planned: [number, number, SpeciesId[]][] = [
      [36, 36, Array(8).fill('standard')],
      [24, 36, Array(4).fill(['fast', 'charger']).flat()],
      [12, 36, Array(4).fill(['heavy', 'blinker']).flat()],
      [0, 45, Array(8).fill('tank')],
    ];
    const expected = planned
      .flatMap(([start, interval, species], group) => species.map((id, i) => ({ tick: start + i * interval, group, id })))
      .sort((a, b) => a.tick - b.tick || a.group - b.group)
      .map(({ tick, id }) => [tick, id]);
    expect(expected).toHaveLength(32);
    expect(spawns(6)).toEqual(expected);
  });

  it('plays the other waves as planned', () => {
    expect(spawns(1)).toEqual(every(36, Array(8).fill('standard')));
    expect(spawns(2)).toEqual(every(24, Array(12).fill('fast')));
    expect(spawns(5)).toEqual(every(30, Array(8).fill('standard')));
    expect(spawns(7)).toEqual(every(70, Array(3).fill('heavy')));
    expect(spawns(8)).toEqual([[0, 'boss']]);
    for (const wave of [5, 7]) for (const spawn of waveSchedule(WAVES[wave - 1])) expect(spawn.modifiers).toEqual(['elite', 'armored']);
    for (const wave of [1, 2, 3, 4, 6, 8]) for (const spawn of waveSchedule(WAVES[wave - 1])) expect(spawn.modifiers).toBeUndefined();
  });

  it('gives both new monsters 300 HP, 780 on palier 2 and 1404 after a first kill there', () => {
    for (const species of ['charger', 'blinker'] as const) {
      expect(monsterStats({ species })).toMatchObject({ hp: 300, armor: 0, lives: 1 });
      expect(monsterStats({ species }, 2)).toEqual({ ...monsterStats({ species }), hp: 780 });
      expect(respawnHp(monsterStats({ species }, 2).hp, 1)).toBe(1404);
    }
  });
});

describe('wave roster', () => {
  it('lists each species with the same modifiers once, whatever the groups and the order', () => {
    const wave: Wave = { groups: [
      { species: ['heavy', 'fast'], count: 5, startTick: 0, intervalTicks: 10 },
      { species: 'fast', count: 2, startTick: 5, intervalTicks: 10 },
      { species: 'fast', modifiers: ['elite', 'armored'], count: 1, startTick: 0, intervalTicks: 1 },
      { species: 'fast', modifiers: ['armored', 'elite'], count: 3, startTick: 0, intervalTicks: 1 },
      { species: 'fast', modifiers: [['elite', 9]], count: 1, startTick: 0, intervalTicks: 1 },
    ] };
    expect(waveRoster(wave).map(({ species, count }) => [species, count])).toEqual([['heavy', 3], ['fast', 4], ['fast', 4], ['fast', 1]]);
    for (const real of WAVES) {
      expect(waveRoster(real).reduce((sum, entry) => sum + entry.count, 0)).toBe(waveSchedule(real).length);
    }
  });
});
