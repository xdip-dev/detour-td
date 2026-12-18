import type Phaser from 'phaser';
import type { TowerKind } from '../game/config';
import type { Point } from '../game/grid';

type Graphics = Phaser.GameObjects.Graphics;
export const SHOT_TICKS: Record<TowerKind, number> = { long: 9, dual: 8, freeze: 12, short: 12 };

function pixel(g: Graphics, x: number, y: number, size: number, color: number, alpha: number) {
  g.fillStyle(color, alpha).fillRect(Math.round(x - size / 2), Math.round(y - size / 2), size, size);
}

function spark(g: Graphics, x: number, y: number, radius: number, color: number, alpha: number) {
  const r = Math.round(radius);
  g.fillStyle(color, alpha).fillRect(x - r, y - 1, r * 2, 2).fillRect(x - 1, y - r, 2, r * 2);
  pixel(g, x, y, 4, 0xfffbea, alpha);
}

// Keep the beam edges on the pixel grid, including diagonal shots.
function beam(g: Graphics, from: Point, to: Point, width: number, color: number, alpha: number) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / width);
  g.fillStyle(color, alpha);
  for (let i = 0; i < steps; i++) {
    g.fillRect(Math.round(from.x + dx * i / steps - width / 2), Math.round(from.y + dy * i / steps - width / 2), width, width);
  }
}

function blast(g: Graphics, center: Point, range: number, t: number) {
  const { x, y } = center;
  const fade = 1 - t;
  const radius = Math.round(range * (1 - 0.8 * fade ** 3));
  // Scanline pairs form a stepped ring. The hot edge cools to red as the embers drift up.
  for (let dy = -radius; dy <= radius; dy += 2) {
    const edge = Math.round(Math.sqrt(radius ** 2 - Math.max(0, Math.abs(dy) - 1) ** 2));
    const rim = Math.round(Math.sqrt((radius - 1) ** 2 - Math.min(radius - 1, Math.abs(dy)) ** 2));
    const inner = Math.round(Math.sqrt(Math.max(0, (radius - 5) ** 2 - dy ** 2)));
    for (const side of [-1, 1]) {
      g.fillStyle(0xfa4931, fade * 0.85).fillRect(x + (side < 0 ? -edge : inner), y + dy, edge - inner + 1, 2);
      g.fillStyle(0xffbe47, fade).fillRect(x + (side < 0 ? -edge : rim), y + dy, edge - rim + 1, 2);
    }
  }
  for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8;
    const r = radius * (0.65 + (i % 3) * 0.15);
    const ex = x + Math.cos(a) * r, ey = y + Math.sin(a) * r - 9 * t;
    pixel(g, ex, ey, 4, 0xf25729, fade);
    pixel(g, ex, ey - 2, 2, 0xffec80, fade);
  }
  spark(g, x, y - 5, 11 * fade, 0xffdb53, fade ** 2);
}

/** Damage is instant. Light the hit point immediately, then animate the residual energy. */
export function drawShot(g: Graphics, kind: TowerKind, origin: Point, target: Point, t: number, barrel: number, blastRange: number) {
  const fade = 1 - t;
  const { x, y } = target;
  switch (kind) {
    case 'short':
      blast(g, origin, blastRange, t);
      break;
    case 'long': {
      const eye = { x: origin.x, y: origin.y - 4 };
      beam(g, eye, target, 5, 0x9e4fff, fade ** 2 * 0.65);
      beam(g, eye, target, 2, 0xeecaff, fade);
      spark(g, eye.x, eye.y, 8 * fade, 0xeabaff, fade);
      spark(g, x, y, 10 * fade, 0xffffff, fade);
      const r = Math.round(4 + 8 * t);
      for (const dx of [-r, r]) for (const dy of [-r, r]) {
        pixel(g, x + dx, y + dy, 3, 0xd79cff, fade);
      }
      break;
    }
    case 'dual': {
      const muzzle = { x: origin.x + barrel * 6, y: origin.y - 9 };
      spark(g, muzzle.x, muzzle.y, 6 * fade, 0x67ffb5, fade);
      beam(g, muzzle, target, 2, 0x27dbac, fade ** 2 * 0.7);
      // A packet of three bright pulses follows the initial tracer.
      for (let i = 2; i >= 0; i--) {
        const u = Math.min(1, 1.65 * t + 0.14 - i * 0.12);
        if (u < 0 || u === 1) continue;
        const px = muzzle.x + (x - muzzle.x) * u, py = muzzle.y + (y - muzzle.y) * u;
        pixel(g, px, py, 6 - i, 0x13977e, fade);
        pixel(g, px, py, 4 - i, 0xacffda, 1);
      }
      spark(g, x, y, 4 + 4 * t, 0x5affcf, fade);
      break;
    }
    case 'freeze': {
      const crystal = { x: origin.x, y: origin.y - 7 };
      spark(g, crystal.x, crystal.y, 7 * fade, 0xa2edff, fade);
      // A trail of ice crystals breaks up into six radial shards.
      const count = Math.ceil(Math.hypot(x - crystal.x, y - crystal.y) / 9);
      for (let i = 0; i < count; i++) {
        const u = (i + t) / count;
        const px = crystal.x + (x - crystal.x) * u, py = crystal.y + (y - crystal.y) * u;
        pixel(g, px, py, 5, 0x408df3, fade);
        if (i % 2 === 0) spark(g, Math.round(px), Math.round(py), 4, 0x8ddfff, fade);
        else pixel(g, px, py - 1, 3, 0xc3f7ff, fade);
      }
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3 + Math.PI / 2;
        const dx = Math.cos(a), dy = Math.sin(a), r = 5 + t * 11;
        pixel(g, x + dx * r, y + dy * r, 4, 0x5bcaff, fade);
        pixel(g, x + dx * (r + 2), y + dy * (r + 2), 2, 0xf0ffff, fade);
      }
      spark(g, x, y, 6 * fade, 0xbfeaff, fade);
      break;
    }
  }
}
