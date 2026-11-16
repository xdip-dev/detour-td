# Development conventions

- Treat [the project brief](docs/PROJECT_BRIEF.md) as product context. Implement only the milestone or feature requested for the current task.
- Use strict TypeScript. Keep the deterministic, fixed-step simulation in `src/game`, Phaser presentation in `src/rendering`, and React controls in `src/ui`. The simulation must not import Phaser, React, or browser APIs.
- Use typed commands for gameplay and keep balance values in configuration. Use a seeded PRNG for map generation and bump the generator version if a change alters existing seeds.
- Cover gameplay and generation invariants with headless Vitest tests. Run `npm test` and `npm run build` before handing off gameplay changes.
- Use simple, replaceable visuals and keep dependencies small. Do not add backend or multiplayer infrastructure for P0.
- Never commit secrets or local environment files. Keep project documentation versioned.
