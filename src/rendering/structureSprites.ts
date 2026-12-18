import type { TowerKind } from '../game/config';

export function towerSpriteUrl(kind: TowerKind): string {
  return `sprites/tower-${kind}.png`;
}

export const WALL_SPRITE = 'sprites/wall.png';
export const RUIN_SPRITES = ['sprites/ruin.png', 'sprites/ruin-b.png'] as const;

export const MARKER_SPRITES = {
  spawn: 'sprites/spawn.png',
  checkpoint: 'sprites/checkpoint.png',
  exit: 'sprites/exit.png',
};
