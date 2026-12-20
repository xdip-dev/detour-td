import type Phaser from 'phaser';
import type { Point } from '../game/grid';

type Graphics = Phaser.GameObjects.Graphics;

const CHARGE_COLOR = 0xffa23d;
const HALO_COLOR = 0xe2a8ff;
const JUMP_COLOR = 0xb44dff;
const JUMP_CORE = 0xb8fff6;

/** Streaks behind a charging monster: more of them, longer and brighter as it gains momentum. */
export function drawSpeedLines(g: Graphics, x: number, y: number, heading: Point, momentum: number, tick: number): void {
  if (momentum <= 0) return;
  // Start clear of the body, and of the health bar above it when running down.
  const start = heading.y > 0 ? 16 : 14;
  const lines = [0, -6, 6].slice(0, Math.ceil(momentum * 3));
  for (const [i, side] of lines.entries()) {
    const length = Math.round(4 + 12 * momentum + ((tick >> 1) + i * 2) % 4 - i * 2);
    for (const [from, to, color, alpha] of [[0, length, CHARGE_COLOR, 0.9], [length, length * 1.5, CHARGE_COLOR, 0.4]]) {
      const ax = x - heading.x * (start + from) + heading.y * side, ay = y + 2 - heading.y * (start + from) + heading.x * side;
      const bx = ax - heading.x * (to - from), by = ay - heading.y * (to - from);
      g.fillStyle(color, alpha).fillRect(
        Math.round(Math.min(ax, bx)), Math.round(Math.min(ay, by)), Math.max(2, Math.abs(bx - ax)), Math.max(2, Math.abs(by - ay)),
      );
    }
  }
}

/** Four turning arcs: the jump is ready. Nothing is drawn while it recharges. */
export function drawReadyHalo(g: Graphics, x: number, y: number, tick: number): void {
  g.lineStyle(2, HALO_COLOR, 0.95);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + tick * 0.03;
    g.beginPath().arc(x, y, 16, a, a + Math.PI / 3.2).strokePath();
  }
}

function lozenge(g: Graphics, { x, y }: Point, radius: number, width: number, color: number, alpha: number): void {
  g.lineStyle(width, color, alpha).strokePoints([
    { x, y: y - radius }, { x: x + radius, y }, { x, y: y + radius }, { x: x - radius, y },
  ] as Phaser.Math.Vector2[], true, true);
}

/**
 * A jump from its first point to its last, `t` from 0 to 1: a lozenge closes on the departure,
 * another opens on the arrival, and a trail between them follows every bend of the route.
 */
export function drawJump(g: Graphics, path: readonly Point[], t: number): void {
  const fade = 1 - t;
  const lengths = path.slice(1).map((p, i) => Math.abs(p.x - path[i].x) + Math.abs(p.y - path[i].y));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  let walked = 0;
  for (const [i, length] of lengths.entries()) {
    for (let d = 0; d < length; d += 6) {
      // The trail goes out from the departure towards the arrival.
      const alpha = Math.min(1, Math.max(0, 1.4 * ((walked + d) / total + 0.5) - 1.9 * t));
      if (alpha === 0) continue;
      const x = Math.round(path[i].x + (path[i + 1].x - path[i].x) * d / length);
      const y = Math.round(path[i].y + (path[i + 1].y - path[i].y) * d / length);
      g.fillStyle(JUMP_COLOR, alpha * 0.8).fillRect(x - 3, y - 3, 6, 6);
      g.fillStyle(JUMP_CORE, alpha).fillRect(x - 1, y - 1, 2, 2);
    }
    walked += length;
  }
  lozenge(g, path[0], 3 + 11 * fade, 2, JUMP_COLOR, fade);
  lozenge(g, path[path.length - 1], 6 + 14 * t, 3, JUMP_COLOR, fade);
  lozenge(g, path[path.length - 1], 4 + 10 * t, 2, JUMP_CORE, fade);
}
