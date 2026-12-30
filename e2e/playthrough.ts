import { createServer } from 'vite';
import type { Plugin, ViteDevServer } from 'vite';
import { afterAll, beforeAll, it } from 'vitest';
import { DEFAULT_SEED } from '../src/game/config';
import { generateMap } from '../src/game/generation';
import { cellPoint } from '../src/game/grid';
import { MazeWorld } from '../src/game/world';
import { fr as t } from '../src/ui/i18n/fr';
import { openChrome } from './chrome';
import { ECONOMY, LIMITS, waveReward } from './stakes';

// Checks that the interface is still wired to the game, and nothing about its looks: what is on
// the page is found by its name, taken from the game's own texts, so it can be moved, restyled or
// reworded freely. Only a change in what the player does should ever change this path.

const CACHE = 'node_modules/.vite-e2e';

/** Gives the page stakes.ts wherever the game asks for its configuration, as `vi.mock` does in other tests. */
const ownStakes: Plugin = {
  name: 'own-stakes',
  enforce: 'pre',
  resolveId(source, importer) {
    if (source.endsWith('/config') && !importer?.endsWith('/stakes.ts')) return this.resolve('/e2e/stakes.ts');
  },
};

let server: ViteDevServer;

beforeAll(async () => {
  server = await createServer({
    // As in production: no test waves, no start read from the URL.
    mode: 'test',
    // Hides the VITE_ variables, PostHog's token among them: a test must never be measured.
    // `envDir: false` would not do: Vitest has already read .env.local.
    envPrefix: 'E2E_',
    // Leaves a running `npm run dev` alone, and ignores the files edited meanwhile.
    cacheDir: CACHE,
    server: { port: 5199, watch: null },
    plugins: [ownStakes],
    logLevel: 'error',
  });
  await server.listen();
});
afterAll(() => server.close());

it.concurrent.for([
  { screen: 'computer', width: 1440, height: 900 },
  { screen: 'phone', width: 375, height: 812 },
])('a new player builds, plays a wave and finds the run again, on a $screen', async ({ screen, width, height }, { expect, onTestFinished }) => {
  const [url] = server.resolvedUrls!.local;
  const map = generateMap(DEFAULT_SEED);
  const route = new MazeWorld(map).navigation.routes.flat();
  // Off the route, so always allowed; the last one, as far as possible from the corner where every click falls right.
  const cell = Array.from({ length: map.width * map.height }, (_, i) => i).filter(i => !map.terrain.has(i) && !route.includes(i)).at(-1)!;
  const { x, y } = cellPoint(map, cell);
  const page = await openChrome(width, height);
  onTestFinished(page.close);
  const clickCell = () => page.clickIn(t.gridLabel, (x + 0.5) / map.width, (y + 0.5) / map.height);

  try {
    await page.visit(url);
    await page.click(t.tutorial.skip);

    await page.click(t.towers.long);
    await clickCell();
    await page.reads(t.goldAvailable, ECONOMY.startingGold - ECONOMY.towerCost);
    await page.click(t.stats);
    await page.sees(`${x + 1}, ${y + 1}`);
    await page.click(t.closeStats);

    await page.click(t.undo);
    await page.reads(t.goldAvailable, ECONOMY.startingGold);
    await clickCell();

    await page.click(t.instantSpeed);
    await page.click(t.launchWave(1));
    await page.canClick(t.launchWave(2));
    const gold = ECONOMY.startingGold - ECONOMY.towerCost + waveReward(1);
    await page.reads(t.goldAvailable, gold);
    // `instant` only lasts one wave.
    await page.isOn('×10');

    // Back later: no tutorial any more, and the same run.
    await page.visit(url);
    await page.click(t.savedRun.resume);
    await page.canClick(t.launchWave(2));
    await page.reads(t.goldAvailable, gold);
    await page.sees(`${t.towersCount} 1 / ${LIMITS.towers}`);

    expect(page.errors).toEqual([]);
  } catch (error) {
    const file = `${CACHE}/failed-on-${screen}.png`;
    await page.screenshot(file);
    (error as Error).message += `\nWhat the player sees: ${file}`;
    throw error;
  }
});
