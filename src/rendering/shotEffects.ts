import type Phaser from 'phaser';
import type { TowerKind } from '../game/config';
import type { Point } from '../game/grid';

type Graphics = Phaser.GameObjects.Graphics;
export const SHOT_TICKS: Record<TowerKind, number> = { long: 9, dual: 8, freeze: 14, short: 12 };
/** Share of the freeze animation spent throwing the snowball; it bursts for the rest. */
const SNOWBALL_FLIGHT = 2 / SHOT_TICKS.freeze;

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

/** Rows of a round 9 px snowball, lit from the top left. */
const SNOWBALL = ['..ooooo..', '.owwwwpo.', 'owwwwwppo', 'owwwwwppo', 'owwwwppbo', 'owwwpppbo', 'oppppbbbo', '.opbbbbo.', '..ooooo..'];
const SNOW_COLORS: Record<string, number> = { o: 0x1a407f, w: 0xffffff, p: 0xb1f6ff, b: 0x55caff };

/** The ball flies in a low arc, shedding snow behind it. */
function snowball(g: Graphics, from: Point, to: Point, t: number) {
  const at = (u: number): Point => ({
    x: from.x + (to.x - from.x) * u,
    y: from.y + (to.y - from.y) * u - 10 * Math.sin(Math.PI * u),
  });
  for (let i = 4; i >= 1; i--) {
    const u = t - i * 0.1;
    if (u < 0) continue;
    const { x, y } = at(u);
    pixel(g, x, y + (i % 2 === 0 ? 2 : -1), 5 - i, i % 2 === 0 ? 0x8ddfff : 0xffffff, 1 - i * 0.18);
  }
  const { x, y } = at(t);
  const left = Math.round(x) - 4, top = Math.round(y) - 4;
  SNOWBALL.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) {
      if (row[dx] !== '.') g.fillStyle(SNOW_COLORS[row[dx]], 1).fillRect(left + dx, top + dy, 1, 1);
    }
  });
}

/** Snow bursts out to the edge of the slowed area, thin enough to keep the route readable. */
function snowburst(g: Graphics, center: Point, radius: number, t: number) {
  const fade = 1 - t;
  const reach = radius * (1 - 0.8 * fade ** 3);
  g.fillStyle(0xb1f6ff, 0.22 * fade).fillCircle(center.x, center.y, reach);
  const rim = 28;
  for (let i = 0; i < rim; i++) {
    const a = i * Math.PI * 2 / rim;
    const x = center.x + Math.cos(a) * reach, y = center.y + Math.sin(a) * reach;
    pixel(g, x, y, i % 2 === 0 ? 4 : 3, i % 2 === 0 ? 0xffffff : 0x55caff, fade);
  }
  // Clumps thrown at uneven distances, falling back as they fade.
  for (let i = 0; i < 14; i++) {
    const a = i * Math.PI / 7 + 0.2;
    const r = reach * (0.35 + (i % 3) * 0.2);
    const x = center.x + Math.cos(a) * r, y = center.y + Math.sin(a) * r - 5 * Math.sin(Math.PI * t);
    pixel(g, x, y + 1, 5, 0x55caff, fade * 0.8);
    pixel(g, x, y, 4, 0xffffff, fade);
  }
  spark(g, center.x, center.y, 9 * fade, 0xb1f6ff, fade);
}

/**
 * Damage is instant. Light the hit point immediately, then animate the residual energy; only the
 * snowball takes a brief flight first. `radius` is the size of the area to draw, in pixels.
 */
export function drawShot(g: Graphics, kind: TowerKind, origin: Point, target: Point, t: number, barrel: number, radius: number) {
  const fade = 1 - t;
  const { x, y } = target;
  switch (kind) {
    case 'short':
      blast(g, origin, radius, t);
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
      if (t < SNOWBALL_FLIGHT) snowball(g, { x: origin.x, y: origin.y - 8 }, target, t / SNOWBALL_FLIGHT);
      else snowburst(g, target, radius, (t - SNOWBALL_FLIGHT) / (1 - SNOWBALL_FLIGHT));
      break;
    }
  }
}
