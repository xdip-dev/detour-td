import { afterEach, expect, it, vi } from 'vitest';
import { forgetRun, readRun, writeRun } from '../src/ui/savedRuns';
import type { StoredRun } from '../src/ui/savedRuns';

const RUN: StoredRun = {
  commands: [{ tick: 0, command: { type: 'start-wave' } }],
  ticks: 12,
  progress: { phase: 'wave', tier: 1, wave: 1, lives: 30, gold: 5 },
};

function browser(storage: Partial<Storage>) {
  vi.stubGlobal('window', { localStorage: storage });
}

/** A storage that works; returns what it holds. */
function working(): Map<string, string> {
  const entries = new Map<string, string>();
  browser({
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => { entries.set(key, value); },
    removeItem: key => { entries.delete(key); },
  });
  return entries;
}

afterEach(() => vi.unstubAllGlobals());

it('keeps one run per seed', () => {
  working();
  const other: StoredRun = { ...RUN, ticks: 40, trace: { prepMs: 1200 } };
  writeRun('A', RUN);
  writeRun('B', RUN);
  writeRun('B', other);
  expect(readRun('A')).toEqual(RUN);
  expect(readRun('B')).toEqual(other);
  expect(readRun('C')).toBeUndefined();
  forgetRun('A');
  expect(readRun('A')).toBeUndefined();
  expect(readRun('B')).toEqual(other);
});

it('ignores what it could not even show', () => {
  const entries = working();
  writeRun('A', RUN);
  const [key] = entries.keys();
  for (const text of ['', '{', 'null', '3', '[]', '{}', JSON.stringify({ ...RUN, progress: null }),
    JSON.stringify({ ...RUN, progress: { ...RUN.progress, gold: 'lots' } }), JSON.stringify({ ...RUN, progress: { ...RUN.progress, lives: undefined } })]) {
    entries.set(key, text);
    expect([text, readRun('A')]).toEqual([text, undefined]);
  }
});

it('lets the game go on when the browser blocks or fills its storage', () => {
  const refuse = () => { throw new Error('denied'); };
  browser({ getItem: refuse, setItem: refuse, removeItem: refuse });
  expect(() => { writeRun('A', RUN); forgetRun('A'); }).not.toThrow();
  expect(readRun('A')).toBeUndefined();
});
