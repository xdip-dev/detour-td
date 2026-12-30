import { defineConfig } from 'vitest/config';

// Apart from `npm test`, which stays headless: this one needs Chrome.
export default defineConfig({
  test: { include: ['e2e/playthrough.ts'], testTimeout: 30_000, hookTimeout: 30_000 },
});
