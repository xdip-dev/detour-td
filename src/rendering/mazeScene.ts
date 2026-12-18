import Phaser from 'phaser';
import { SIMULATION, TOWERS } from '../game/config';
import type { SpeciesId, TowerKind } from '../game/config';
import { cellPoint, itinerary } from '../game/grid';
import type { Point } from '../game/grid';
import type { CombatOutcome, EditTool, MazeWorld, RunStats, Shot } from '../game/world';

const TILE = 32;
const HALF = TILE / 2;
const TICK_MS = 1000 / SIMULATION.tickRate;
// Plan d'architecte: chalk pastels on blueprint blue.
const SEGMENT_COLORS = [0xf4f7fa, 0x9fe7d9, 0xffd48a, 0xf7b7c8];
const MARKERS = { spawn: 0x7fe0d0, checkpoint: 0xf4f7fa, exit: 0xff6b5e };
const TOWER_COLORS: Record<TowerKind, number> = { freeze: 0xbfe6ff, short: 0xff8a5c, dual: 0x7fe0d0, long: 0xc9b3ff };
// Each species has its own body, and may wear its own crown. Overlays then show its
// modifiers (elite), final stats (armor) and state (slow).
const MONSTER_STYLE: Record<SpeciesId, { color: number; size: number; crown?: number }> = {
  heavy: { color: 0xb59cff, size: 10 },
  standard: { color: 0xffc27a, size: 8 },
  fast: { color: 0x9bf0a6, size: 6 },
  tank: { color: 0x8fb3c9, size: 10 },
  brute: { color: 0xff8a8a, size: 11 },
  boss: { color: 0xff4f6d, size: 14, crown: 0xffd166 },
};
// Species drawn from a sheet in public/: one walk cycle facing right, in a single row of
// square frames (any count). Species without a sheet, or whose file fails to load, keep the drawn body.
const MONSTER_SHEETS: Partial<Record<SpeciesId, string>> = { fast: 'sprites/fast.png' };
const SHEET_FRAME = 32;
const WALK_CYCLE_TICKS = 12;
const ELITE_CROWN = 0xc3ced9;
const SHOT_TICKS = 8;
// Kill marker: a small fading ring and a rising "+N" (about 0.4 s at ×1), distinct from shots, blasts and exits.
const KILL_TICKS = 12;
const KILL_COLOR = 0x9fe7d9;
const EXIT_TICKS = 18;
const FLASH_TICKS = 6;
const FLOAT_STYLE = { fontFamily: 'monospace', fontSize: '11px', fontStyle: 'bold', stroke: '#0b1a2c', strokeThickness: 3 };

/** `select` inspects a structure; `move` picks the destination of the selected one. */
export type BuildTool = EditTool | TowerKind | 'select' | 'move';

export type CombatSpeed = 1 | 2 | 5 | 10;

export interface BoardControls {
  readonly hover: number | null;
  readonly selected: number | null;
  readonly tool: BuildTool | null;
  readonly showRoute: boolean;
  readonly paused: boolean;
  readonly speed: CombatSpeed;
}

export function mountMaze(
  parent: HTMLElement,
  world: MazeWorld,
  controls: () => BoardControls,
  onStats: (stats: RunStats) => void,
): Phaser.Game {
  const { map } = world;
  const points = itinerary(map);

  class MazeScene extends Phaser.Scene {
    private floor!: Phaser.GameObjects.Graphics;
    private paths!: Phaser.GameObjects.Graphics;
    private tokens!: Phaser.GameObjects.Graphics;
    private bodies!: Phaser.GameObjects.Layer;
    private actors!: Phaser.GameObjects.Graphics;
    private combat!: Phaser.GameObjects.Graphics;
    private outline!: Phaser.GameObjects.Graphics;
    private lastRevision = -1;
    private lastRunRevision = world.runRevision;
    private lastShowRoute = false;
    private lastControls?: BoardControls;
    private lastPreviewAt = -Infinity;
    private stats = world.stats();
    private accumulator = 0;
    private elapsedTicks = 0;
    private outcomes: (CombatOutcome & { expiresAt: number })[] = [];
    private floats: { label: Phaser.GameObjects.Text; y: number; rise: number; createdAt: number; expiresAt: number }[] = [];
    private flashes = new Map<number, number>();
    private shots: { shot: Shot; expiresAt: number }[] = [];
    private sprites = new Map<number, Phaser.GameObjects.Sprite>();
    private spareSprites: Phaser.GameObjects.Sprite[] = [];

    preload(): void {
      for (const [species, url] of Object.entries(MONSTER_SHEETS)) {
        this.load.spritesheet(species, url, { frameWidth: SHEET_FRAME, frameHeight: SHEET_FRAME });
      }
    }

    create(): void {
      this.floor = this.add.graphics();
      this.paths = this.add.graphics();
      this.tokens = this.add.graphics();
      // Sprite bodies sit under `actors`, which draws their health bars and overlays.
      this.bodies = this.add.layer();
      this.actors = this.add.graphics();
      this.combat = this.add.graphics();
      this.outline = this.add.graphics();

      for (const [i, cell] of points.entries()) {
        const { x, y } = this.center(cell);
        const color = i === 0 ? MARKERS.spawn : i === points.length - 1 ? MARKERS.exit : MARKERS.checkpoint;
        this.drawMarker(x, y, color);
        if (i === 0 || i === points.length - 1) {
          const g = this.tokens;
          if (i === 0) {
            g.fillStyle(0x0f2e2a).fillRect(x - 6, y - 5, 4, 10);
            g.fillTriangle(x - 1, y - 6, x + 6, y, x - 1, y + 6);
          } else {
            g.fillStyle(0x3d1512).fillRect(x - 6, y - 6, 3, 12).fillRect(x + 3, y - 6, 3, 12);
            g.fillRect(x - 3, y - 6, 6, 3).fillRect(x - 3, y + 3, 6, 3);
          }
        } else {
          this.add.text(x, y - 1, String(i), {
            fontFamily: 'monospace',
            fontSize: '15px',
            fontStyle: 'bold',
            color: '#13263f',
          }).setOrigin(0.5).setDepth(1);
        }
      }
    }

    update(time: number, delta: number): void {
      const settings = controls();
      const restarted = this.lastRunRevision !== world.runRevision;
      if (restarted) {
        this.lastRunRevision = world.runRevision;
        this.accumulator = 0;
        this.elapsedTicks = 0;
        this.shots = [];
        this.outcomes = [];
        this.clearFloats();
        this.flashes.clear();
        this.releaseSprites();
        this.combat.clear();
      }
      let stepped = false;
      if (!settings.paused) {
        this.accumulator += Math.min(delta, 100) * settings.speed;
        while (this.accumulator >= TICK_MS) {
          this.elapsedTicks++;
          const shots = world.step();
          for (const outcome of world.combatOutcomes) this.addOutcome(outcome);
          for (const shot of shots) {
            this.shots.push({ shot, expiresAt: this.elapsedTicks + SHOT_TICKS });
          }
          this.accumulator -= TICK_MS;
          stepped = true;
        }
      }

      const rebuilt = this.lastRevision !== world.revision;
      if (rebuilt) this.drawFloor();
      if (rebuilt || this.lastShowRoute !== settings.showRoute) this.drawPaths(settings.showRoute);
      const previousGold = this.stats.gold;
      if (stepped || restarted || rebuilt) this.publishStats();
      const goldChanged = this.stats.gold !== previousGold;

      const hasEnemies = this.stats.active > 0;
      if (hasEnemies || this.actors.commandBuffer.length > 0) this.drawEnemies(this.accumulator / TICK_MS);
      if (this.shots.length > 0 || this.outcomes.length > 0 || this.combat.commandBuffer.length > 0) this.drawShots();
      if (this.floats.length > 0) this.drawFloats();

      const moved = settings.hover !== this.lastControls?.hover || settings.tool !== this.lastControls?.tool || settings.selected !== this.lastControls?.selected;
      const movingEnemy = settings.hover !== null && hasEnemies && !settings.paused && time - this.lastPreviewAt >= 100;
      if (rebuilt || restarted || goldChanged || moved || movingEnemy || (!hasEnemies && this.lastPreviewAt !== -Infinity)) {
        this.drawHover(settings);
        this.lastPreviewAt = hasEnemies ? time : -Infinity;
      }

      this.lastRevision = world.revision;
      this.lastShowRoute = settings.showRoute;
      this.lastControls = settings;
    }

    private addOutcome(outcome: CombatOutcome): void {
      const kill = outcome.kind === 'kill';
      const ticks = kill ? KILL_TICKS : EXIT_TICKS;
      this.outcomes.push({ ...outcome, expiresAt: this.elapsedTicks + ticks });
      if (kill) this.flashes.set(outcome.enemy, this.elapsedTicks + FLASH_TICKS);
      const x = outcome.point.x * TILE + HALF, y = outcome.point.y * TILE + HALF - (kill ? 14 : 18);
      const label = this.add.text(x, y, `${kill ? '+' : '−'}${outcome.lives}`, { ...FLOAT_STYLE, color: kill ? '#9fe7d9' : '#ff6b5e' })
        .setOrigin(0.5).setDepth(2);
      this.floats.push({ label, y, rise: kill ? 10 : 8, createdAt: this.elapsedTicks, expiresAt: this.elapsedTicks + ticks });
    }

    private drawFloats(): void {
      this.floats = this.floats.filter((float) => {
        if (float.expiresAt > this.elapsedTicks) return true;
        float.label.destroy();
        return false;
      });
      for (const float of this.floats) {
        const t = (this.elapsedTicks - float.createdAt) / (float.expiresAt - float.createdAt);
        float.label.setY(float.y - float.rise * t).setAlpha(1 - t * t);
      }
    }

    private clearFloats(): void {
      for (const float of this.floats) float.label.destroy();
      this.floats = [];
    }

    private center(cell: number): Point {
      const { x, y } = cellPoint(map, cell);
      return { x: x * TILE + HALF, y: y * TILE + HALF };
    }

    private drawFloor(): void {
      const g = this.floor.clear();
      const { terrain } = world.map;
      for (let y = 0; y < map.height; y++) {
        for (let x = 0; x < map.width; x++) {
          const cell = y * map.width + x;
          const px = x * TILE;
          const py = y * TILE;
          const noise = (Math.imul(cell + 17, 0x45d9f3b) >>> 18) % 31;
          // Blueprint paper: the canvas background shows through as grid lines, stronger every 6 cells.
          g.fillStyle(0x1d3a5f).fillRect(px + 1, py + 1, TILE - 1, TILE - 1);
          if (x % 6 === 0) g.fillStyle(0x3b5f8c, 0.55).fillRect(px, py, 1, TILE);
          if (y % 6 === 0) g.fillStyle(0x3b5f8c, 0.55).fillRect(px, py, TILE, 1);

          if (terrain.has(cell)) {
            drawRock(g, px, py, noise);
          } else if (world.obstacles.has(cell)) {
            const structure = world.structureAt(cell);
            if (structure?.type === 'tower') {
              drawTower(g, px + HALF, py + HALF, structure.kind);
              drawLevels(g, px, py, structure.levels.damage, structure.levels.speed);
            } else drawWall(g, px, py);
          }
        }
      }
    }

    private drawPaths(visible: boolean): void {
      const g = this.paths.clear();
      if (!visible) return;

      world.navigation.routes.forEach((route, segment) => {
        const color = SEGMENT_COLORS[segment % SEGMENT_COLORS.length];
        for (let i = 1; i < route.length; i++) {
          const a = this.center(route[i - 1]);
          const b = this.center(route[i]);
          g.lineStyle(4, color, 0.2).lineBetween(a.x, a.y, b.x, b.y);
        }
        for (let i = 1; i < route.length; i++) {
          const a = this.center(route[i - 1]);
          const b = this.center(route[i]);
          const dx = (b.x - a.x) / TILE;
          const dy = (b.y - a.y) / TILE;
          const x = a.x + dx * HALF;
          const y = a.y + dy * HALF;
          g.fillStyle(color, 0.83);
          if (i % 3 === 0) g.fillTriangle(x + dx * 4, y + dy * 4, x - dx * 3 + dy * 3, y - dy * 3 + dx * 3, x - dx * 3 - dy * 3, y - dy * 3 - dx * 3);
          else g.fillRect(x - 1, y - 1, 3, 3);
        }
      });
    }

    private drawMarker(x: number, y: number, color: number): void {
      const g = this.tokens;
      g.fillStyle(color, 0.16).fillRect(x - 15, y - 15, 30, 30);
      g.fillStyle(0x0b1a2c, 0.75).fillRect(x - 11, y - 8, 24, 22);
      g.fillStyle(color).fillRect(x - 9, y - 11, 18, 22).fillRect(x - 11, y - 9, 22, 18);
      g.fillStyle(0xffffff, 0.36).fillRect(x - 8, y - 10, 16, 2);
    }

    private drawEnemies(alpha: number): void {
      const g = this.actors.clear();
      const enemies = world.enemyViews(alpha);
      this.releaseSprites(new Set(enemies.map(enemy => enemy.id)));
      for (const enemy of enemies) {
        const x = Math.round(enemy.x * TILE + HALF);
        const y = Math.round(enemy.y * TILE + HALF);
        const { color, size, crown } = MONSTER_STYLE[enemy.species];
        if (enemy.slowed) g.lineStyle(2, 0xbfe6ff, 0.9).strokeCircle(x, y, size + 5);
        // Armored monsters wear a steel outline.
        if (enemy.armor > 0) g.lineStyle(2, 0xd8dee6, 0.95).strokeRect(x - size - 2, y - 8, size * 2 + 4, 15);
        const sprite = this.placeSprite(enemy.id, enemy.species, x, y, alpha);
        if (!sprite) {
          g.fillStyle(0x0b1a2c, 0.6).fillRect(x - size, y + 3, size * 2, 6);
          g.fillStyle(color).fillRect(x - size, y - 6, size * 2, 11).fillRect(x - size + 3, y - 8, size * 2 - 6, 3);
          g.fillStyle(0x13263f).fillRect(x - 4, y - 4, 2, 3).fillRect(x + 2, y - 4, 2, 3);
        }
        g.fillStyle(0x0b1a2c).fillRect(x - size - 1, y - 13, size * 2 + 2, 4);
        const hpWidth = Math.ceil(size * 2 * enemy.hp / enemy.maxHp);
        g.fillStyle(0xf4f7fa).fillRect(x - size, y - 12, hpWidth, 2);
        // A crowned species (the boss's gold) keeps its own; elites otherwise wear silver.
        const crownColor = crown ?? (enemy.modifiers.includes('elite') ? ELITE_CROWN : undefined);
        if (crownColor !== undefined) drawCrown(g, x, y - 14, crownColor);
        // A respawned monster blinks for a moment to show it starts over: white, or faded for
        // a sprite (the canvas renderer cannot tint).
        const flash = this.flashes.get(enemy.id);
        if (flash !== undefined) {
          if (flash <= this.elapsedTicks) this.flashes.delete(enemy.id);
          else if (sprite) sprite.setAlpha(1 - 0.7 * (flash - this.elapsedTicks) / FLASH_TICKS);
          else g.fillStyle(0xffffff, 0.6 * (flash - this.elapsedTicks) / FLASH_TICKS).fillRect(x - size, y - 8, size * 2, 13);
        }
      }
    }

    /**
     * Places the sprite of a monster, if its species has a sheet. The walk frame comes from
     * simulation time, so it follows the combat speed and freezes with the pause.
     */
    private placeSprite(id: number, species: SpeciesId, x: number, y: number, alpha: number): Phaser.GameObjects.Sprite | undefined {
      if (!MONSTER_SHEETS[species] || !this.textures.exists(species)) return undefined;
      let sprite = this.sprites.get(id);
      if (!sprite) {
        sprite = this.spareSprites.pop();
        if (!sprite) {
          sprite = new Phaser.GameObjects.Sprite(this, x, y, species);
          this.bodies.add(sprite);
        }
        sprite.setTexture(species).setFlipX(false).setVisible(true).setX(x);
        this.sprites.set(id, sprite);
      }
      // Vertical moves keep the last side faced.
      if (x !== sprite.x) sprite.setFlipX(x < sprite.x);
      const frames = sprite.texture.frameTotal - 1; // Phaser counts the whole image as a frame.
      const cycle = (this.elapsedTicks + alpha) / WALK_CYCLE_TICKS;
      return sprite.setPosition(x, y).setAlpha(1).setFrame(Math.floor(cycle * frames + id) % frames);
    }

    /** Hides the sprites of monsters that left the map, kept for the next ones. */
    private releaseSprites(active?: ReadonlySet<number>): void {
      for (const [id, sprite] of this.sprites) {
        if (active?.has(id)) continue;
        this.sprites.delete(id);
        this.spareSprites.push(sprite.setVisible(false));
      }
    }

    private drawShots(): void {
      const g = this.combat.clear();
      this.outcomes = this.outcomes.filter(effect => effect.expiresAt > this.elapsedTicks);
      for (const effect of this.outcomes) {
        const x = effect.point.x * TILE + HALF, y = effect.point.y * TILE + HALF;
        if (effect.kind === 'exit') {
          g.lineStyle(3, 0xff6b5e, (effect.expiresAt - this.elapsedTicks) / EXIT_TICKS).strokeRect(x - 14, y - 14, 28, 28);
        } else {
          const t = 1 - (effect.expiresAt - this.elapsedTicks) / KILL_TICKS;
          g.lineStyle(1.5, KILL_COLOR, 0.7 * (1 - t)).strokeCircle(x, y, 5 + 8 * t);
        }
      }
      this.shots = this.shots.filter(({ expiresAt }) => expiresAt > this.elapsedTicks);
      for (const { shot, expiresAt } of this.shots) {
        const from = this.center(shot.cell);
        const x = Math.round(shot.target.x * TILE + HALF);
        const y = Math.round(shot.target.y * TILE + HALF);
        const alpha = (expiresAt - this.elapsedTicks) / SHOT_TICKS;
        const color = TOWER_COLORS[shot.kind];
        if (shot.kind === 'short') {
          const radius = TOWERS.short.range * TILE;
          g.fillStyle(color, alpha * 0.2).fillCircle(x, y, radius);
          g.lineStyle(2, color, alpha).strokeCircle(x, y, radius);
        } else {
          g.lineStyle(5, color, alpha * 0.36).lineBetween(from.x, from.y, x, y);
          g.lineStyle(2, color, alpha).lineBetween(from.x, from.y, x, y);
        }
        g.fillStyle(0xffffff, alpha).fillRect(x - 2, y - 2, 4, 4);
      }
    }

    private drawHover(settings: BoardControls): void {
      const g = this.outline.clear();
      const tool = settings.tool ?? 'select';
      const selected = settings.selected !== null && world.structureAt(settings.selected) ? settings.selected : null;
      if (selected !== null) this.drawSelection(selected, tool === 'move' ? 0.35 : 1);
      if (settings.hover === null) return;
      const { x, y } = this.center(settings.hover);

      if (tool === 'select' || (tool === 'move' && selected === null)) {
        // Inspection only: highlight what a click would select.
        const structure = world.structureAt(settings.hover);
        if (!structure || settings.hover === selected) return;
        if (structure.type === 'tower') this.drawRange(x, y, structure.kind, TOWER_COLORS[structure.kind], 0.5);
        g.lineStyle(2, 0xf4f7fa, 0.75).strokeRect(x - 14, y - 14, 28, 28);
        return;
      }
      if (tool === 'move') {
        const valid = world.previewMove(selected!, settings.hover) === 'ok';
        const moving = world.towerAt(selected!);
        const color = valid ? moving ? TOWER_COLORS[moving] : 0xf4f7fa : 0xff6b5e;
        if (moving) this.drawRange(x, y, moving, color, 0.72);
        g.fillStyle(color, 0.16).fillRect(x - 14, y - 14, 28, 28);
        g.lineStyle(2, color, 1).strokeRect(x - 14, y - 14, 28, 28);
        return;
      }

      const mode = tool === 'remove' || tool === 'break-rock' ? tool : 'place';
      const selectedTower = tool === 'place' || tool === 'remove' || tool === 'break-rock' ? undefined : tool;
      const valid = world.preview(mode, settings.hover, selectedTower) === 'ok';
      const existingTower = mode === 'break-rock' ? undefined : world.towerAt(settings.hover);
      const tower = existingTower ?? selectedTower;
      if (tower) this.drawRange(x, y, tower, existingTower || valid ? TOWER_COLORS[tower] : 0xff6b5e, 0.72);
      const color = !valid && !existingTower ? 0xff6b5e
        : mode !== 'place' ? 0xffb547 : tower ? TOWER_COLORS[tower] : 0xf4f7fa;
      g.fillStyle(color, 0.16).fillRect(x - 14, y - 14, 28, 28);
      g.lineStyle(2, color, 1).strokeRect(x - 14, y - 14, 28, 28);
    }

    private drawRange(x: number, y: number, tower: TowerKind, color: number, alpha: number): void {
      const radius = TOWERS[tower].range * TILE;
      this.outline.fillStyle(color, 0.07 * alpha / 0.72).fillCircle(x, y, radius);
      this.outline.lineStyle(2, color, alpha).strokeCircle(x, y, radius);
    }

    /** The inspected structure: a bright corner frame, plus its range for a tower. */
    private drawSelection(cell: number, alpha: number): void {
      const g = this.outline;
      const { x, y } = this.center(cell);
      const tower = world.towerAt(cell);
      if (tower) this.drawRange(x, y, tower, TOWER_COLORS[tower], 0.9 * alpha);
      g.lineStyle(2, 0xffffff, alpha);
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const cx = x + sx * 16, cy = y + sy * 16;
        g.lineBetween(cx, cy, cx - sx * 7, cy).lineBetween(cx, cy, cx, cy - sy * 7);
      }
    }

    private publishStats(): void {
      const stats = world.stats();
      if (stats.phase !== this.stats.phase || stats.damage !== this.stats.damage || stats.lives !== this.stats.lives || stats.gold !== this.stats.gold || stats.wave !== this.stats.wave ||
          stats.active !== this.stats.active || stats.waiting !== this.stats.waiting ||
          stats.killed !== this.stats.killed || stats.finished !== this.stats.finished || stats.waveTally !== this.stats.waveTally) {
        this.stats = stats;
        onStats(stats);
      }
    }
  }

  return new Phaser.Game({
    type: Phaser.CANVAS,
    parent,
    width: map.width * TILE,
    height: map.height * TILE,
    backgroundColor: '#2a4b76',
    pixelArt: true,
    banner: false,
    audio: { noAudio: true },
    input: { keyboard: false, mouse: false, touch: false, gamepad: false },
    scene: MazeScene,
  });
}

/** A three-point crown whose base sits just above `bottom`, outlined to read on any body. */
function drawCrown(g: Phaser.GameObjects.Graphics, x: number, bottom: number, color: number): void {
  g.fillStyle(0x0b1a2c, 0.85).fillRect(x - 6, bottom - 8, 13, 9);
  g.fillStyle(color)
    .fillRect(x - 5, bottom - 3, 11, 3)
    .fillRect(x - 5, bottom - 6, 2, 3)
    .fillRect(x - 1, bottom - 7, 3, 4)
    .fillRect(x + 4, bottom - 6, 2, 3);
}

function drawTower(g: Phaser.GameObjects.Graphics, x: number, y: number, kind: TowerKind): void {
  const color = TOWER_COLORS[kind];
  g.fillStyle(0x0b1a2c, 0.8).fillRect(x - 13, y - 11, 26, 25);
  g.fillStyle(0x8fa9c9).fillRect(x - 11, y - 9, 22, 20);
  g.fillStyle(0x173052).fillRect(x - 9, y - 7, 18, 16);
  g.fillStyle(color).fillRect(x - 7, y - 4, 14, 10);
  if (kind === 'dual') {
    g.fillRect(x - 6, y - 12, 4, 9).fillRect(x + 2, y - 12, 4, 9);
  } else {
    const width = kind === 'short' ? 8 : 4;
    g.fillRect(x - width / 2, y - 13, width, 10);
  }
  g.fillStyle(0xffffff, 0.45).fillRect(x - 5, y - 3, 10, 2);
}

/** Upgrade pips along the tower's base: damage on the left, speed on the right, up to four each. */
function drawLevels(g: Phaser.GameObjects.Graphics, x: number, y: number, damage: number, speed: number): void {
  for (let i = 0; i < Math.min(damage, 4); i++) g.fillStyle(0xffb547).fillRect(x + 4 + i * 3, y + 28, 2, 2);
  for (let i = 0; i < Math.min(speed, 4); i++) g.fillStyle(0x7fe0d0).fillRect(x + 26 - i * 3, y + 28, 2, 2);
}

/** Rocks read as hatched, pre-existing ground on the plan, with a chalk outline. */
function drawRock(g: Phaser.GameObjects.Graphics, x: number, y: number, noise: number): void {
  g.fillStyle(0x15304f).fillRect(x + 1, y + 1, TILE - 1, TILE - 1);
  g.lineStyle(1, 0x4f6f98, 0.9);
  const offset = noise % 6;
  for (let k = offset; k < TILE * 2; k += 6) {
    const a = Math.min(k, TILE - 1), b = Math.max(0, k - TILE + 1);
    g.lineBetween(x + 1 + b, y + a, x + a, y + 1 + b);
  }
  g.lineStyle(1, 0x8fa9c9, 0.85).strokeRect(x + 3.5, y + 3.5, TILE - 6, TILE - 6);
}

/** Walls are drawn as solid chalk blocks, the "poché" of an architectural plan. */
function drawWall(g: Phaser.GameObjects.Graphics, x: number, y: number): void {
  g.fillStyle(0x0b1a2c, 0.7).fillRect(x + 3, y + 5, 28, 27);
  g.fillStyle(0xdce5f0).fillRect(x + 2, y + 2, 28, 28);
  g.fillStyle(0xffffff).fillRect(x + 2, y + 2, 28, 3);
  g.lineStyle(1, 0xb7c6d9, 1);
  g.lineBetween(x + 2, y + 16, x + 30, y + 16).lineBetween(x + 16, y + 5, x + 16, y + 16).lineBetween(x + 9, y + 16, x + 9, y + 30).lineBetween(x + 23, y + 16, x + 23, y + 30);
}
