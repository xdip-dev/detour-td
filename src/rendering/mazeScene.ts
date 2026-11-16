import Phaser from 'phaser';
import { SIMULATION } from '../game/config';
import { cellPoint, itinerary } from '../game/grid';
import type { Point } from '../game/grid';
import type { EditTool, MazeWorld, RunStats } from '../game/world';

const TILE = 32;
const HALF = TILE / 2;
const TICK_MS = 1000 / SIMULATION.tickRate;
const SEGMENT_COLORS = [0x88cbb9, 0xc9e77c, 0xe6cf78, 0xebac81];
const MARKERS = { spawn: 0x8fe5d6, checkpoint: 0xe0f898, exit: 0xffb48a };

export interface BoardControls {
  readonly hover: number | null;
  readonly tool: EditTool;
  readonly showRoute: boolean;
  readonly paused: boolean;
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
    private actors!: Phaser.GameObjects.Graphics;
    private outline!: Phaser.GameObjects.Graphics;
    private lastRevision = -1;
    private lastShowRoute = false;
    private lastControls?: BoardControls;
    private lastPreviewAt = -Infinity;
    private stats = world.stats();
    private accumulator = 0;

    create(): void {
      this.floor = this.add.graphics();
      this.paths = this.add.graphics();
      this.tokens = this.add.graphics();
      this.actors = this.add.graphics();
      this.outline = this.add.graphics();

      for (const [i, cell] of points.entries()) {
        const { x, y } = this.center(cell);
        const color = i === 0 ? MARKERS.spawn : i === points.length - 1 ? MARKERS.exit : MARKERS.checkpoint;
        this.drawMarker(x, y, color);
        if (i === 0 || i === points.length - 1) {
          const g = this.tokens;
          if (i === 0) {
            g.fillStyle(0x1a291f).fillRect(x - 6, y - 5, 4, 10);
            g.fillTriangle(x - 1, y - 6, x + 6, y, x - 1, y + 6);
          } else {
            g.fillStyle(0x392b21).fillRect(x - 6, y - 6, 3, 12).fillRect(x + 3, y - 6, 3, 12);
            g.fillRect(x - 3, y - 6, 6, 3).fillRect(x - 3, y + 3, 6, 3);
          }
        } else {
          this.add.text(x, y - 1, String(i), {
            fontFamily: 'monospace',
            fontSize: '15px',
            fontStyle: 'bold',
            color: '#242d18',
          }).setOrigin(0.5).setDepth(1);
        }
      }
    }

    update(time: number, delta: number): void {
      const settings = controls();
      let stepped = false;
      if (!settings.paused) {
        this.accumulator += Math.min(delta, 100);
        while (this.accumulator >= TICK_MS) {
          world.step();
          this.accumulator -= TICK_MS;
          stepped = true;
        }
      }

      const rebuilt = this.lastRevision !== world.revision;
      if (rebuilt) this.drawFloor();
      if (rebuilt || this.lastShowRoute !== settings.showRoute) this.drawPaths(settings.showRoute);
      if (stepped) this.publishStats();

      const hasEnemies = this.stats.active > 0;
      if (hasEnemies || this.actors.commandBuffer.length > 0) this.drawEnemies(this.accumulator / TICK_MS);

      const moved = settings.hover !== this.lastControls?.hover || settings.tool !== this.lastControls?.tool;
      const movingEnemy = settings.hover !== null && hasEnemies && !settings.paused && time - this.lastPreviewAt >= 100;
      if (rebuilt || moved || movingEnemy || (!hasEnemies && this.lastPreviewAt !== -Infinity)) {
        this.drawHover(settings);
        this.lastPreviewAt = hasEnemies ? time : -Infinity;
      }

      this.lastRevision = world.revision;
      this.lastShowRoute = settings.showRoute;
      this.lastControls = settings;
    }

    private center(cell: number): Point {
      const { x, y } = cellPoint(map, cell);
      return { x: x * TILE + HALF, y: y * TILE + HALF };
    }

    private drawFloor(): void {
      const g = this.floor.clear();
      for (let y = 0; y < map.height; y++) {
        for (let x = 0; x < map.width; x++) {
          const cell = y * map.width + x;
          const px = x * TILE;
          const py = y * TILE;
          const noise = (Math.imul(cell + 17, 0x45d9f3b) >>> 18) % 31;
          g.fillStyle((x + y) % 2 === 0 ? 0x303a2c : 0x2b3528).fillRect(px + 1, py + 1, TILE - 1, TILE - 1);

          if (map.terrain.has(cell)) {
            g.fillStyle(0x252c23).fillRect(px + 1, py + 1, TILE - 1, TILE - 1);
            drawRock(g, px + noise % 5, py + noise % 4, noise % 2 === 0);
          } else if (world.obstacles.has(cell)) {
            drawWall(g, px, py);
          } else if (noise < 10) {
            g.fillStyle(0x46543b, 0.74).fillRect(px + noise + 3, py + 7 + noise, 2, 3);
            g.fillRect(px + noise + 6, py + 9 + noise, 2, 2);
          } else if (noise > 23) {
            g.fillStyle(0x4b5840, 0.5).fillRect(px + 23, py + noise - 7, 2, 2);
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
      g.fillStyle(0x141c13, 0.75).fillRect(x - 11, y - 8, 24, 22);
      g.fillStyle(color).fillRect(x - 9, y - 11, 18, 22).fillRect(x - 11, y - 9, 22, 18);
      g.fillStyle(0xffffff, 0.36).fillRect(x - 8, y - 10, 16, 2);
    }

    private drawEnemies(alpha: number): void {
      const g = this.actors.clear();
      for (const enemy of world.enemyViews(alpha)) {
        const x = Math.round(enemy.x * TILE + HALF);
        const y = Math.round(enemy.y * TILE + HALF);
        g.fillStyle(0x14131b, 0.62).fillRect(x - 8, y + 5, 16, 6);
        g.fillStyle(0x8f75c4).fillRect(x - 7, y - 5, 14, 13);
        g.fillStyle(0xd0b2fb).fillRect(x - 8, y - 6, 16, 10).fillRect(x - 5, y - 9, 10, 3);
        g.fillStyle(0x2b223c).fillRect(x - 4, y - 4, 2, 3).fillRect(x + 2, y - 4, 2, 3);
        g.fillStyle(SEGMENT_COLORS[enemy.nextCheckpoint % SEGMENT_COLORS.length]).fillRect(x - 3, y - 13, 6, 2);
      }
    }

    private drawHover(settings: BoardControls): void {
      const g = this.outline.clear();
      if (settings.hover === null) return;
      const { x, y } = this.center(settings.hover);
      const valid = world.preview(settings.tool, settings.hover) === 'ok';
      const color = !valid ? 0xff977e : settings.tool === 'place' ? 0xe0f898 : 0xffc287;
      g.fillStyle(color, 0.16).fillRect(x - 14, y - 14, 28, 28);
      g.lineStyle(2, color, 1).strokeRect(x - 14, y - 14, 28, 28);
    }

    private publishStats(): void {
      const stats = world.stats();
      if (stats.active !== this.stats.active || stats.waiting !== this.stats.waiting ||
          stats.segmentsReached.some((value, i) => value !== this.stats.segmentsReached[i])) {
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
    backgroundColor: '#20281e',
    pixelArt: true,
    banner: false,
    audio: { noAudio: true },
    input: { keyboard: false, mouse: false, touch: false, gamepad: false },
    scene: MazeScene,
  });
}

function drawRock(g: Phaser.GameObjects.Graphics, x: number, y: number, variant: boolean): void {
  g.fillStyle(0x1a211a, 0.85).fillRect(x + 4, y + 19, 23, 7);
  g.fillStyle(variant ? 0x697367 : 0x59665c);
  g.beginPath().moveTo(x + 3, y + 19).lineTo(x + 5, y + 10).lineTo(x + 11, y + 6)
    .lineTo(x + 19, y + 7).lineTo(x + 24, y + 13).lineTo(x + 25, y + 22)
    .lineTo(x + 19, y + 25).lineTo(x + 8, y + 24).closePath().fillPath();
  g.fillStyle(0x798477, 0.83).fillRect(x + 8, y + 11, 10, 3).fillRect(x + 11, y + 8, 8, 3);
  g.fillStyle(0x454f46).fillRect(x + 17, y + 17, 6, 5).fillRect(x + 8, y + 20, 10, 3);
  g.fillStyle(0x4b574b).fillRect(x + 3, y + 25, 4, 3);
}

function drawWall(g: Phaser.GameObjects.Graphics, x: number, y: number): void {
  g.fillStyle(0x1b2219).fillRect(x + 3, y + 4, 27, 26);
  g.fillStyle(0x896447).fillRect(x + 4, y + 4, 24, 23);
  g.fillStyle(0xd5a16e).fillRect(x + 4, y + 4, 24, 4);
  g.fillStyle(0xbc8a5e).fillRect(x + 5, y + 9, 10, 6).fillRect(x + 17, y + 9, 10, 6);
  g.fillRect(x + 5, y + 17, 5, 5).fillRect(x + 12, y + 17, 10, 5).fillRect(x + 24, y + 17, 3, 5);
  g.fillStyle(0x674a35).fillRect(x + 4, y + 23, 24, 4);
}
