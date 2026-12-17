// Menu: all games in one column on the left side of the camera picture, the
// same size and place whatever the player does (bending or stepping closer
// changes nothing). Reach a hand onto a game and hold to start it, or use the
// remote: ▲ ▼ move, OK starts, ▶ opens the TV check.

import type { Pt } from '../../shared/body';
import { Dwell } from '../../games/dwell';
import { Limbs } from '../../games/limbs';
import { t, type TextKey } from '../../shared/i18n';
import type { Rect } from '../../shared/mapping';
import { drawCritter } from '../critters';
import { drawBody } from '../draw';
import type { Frame, Key, Scene, Stage } from '../stage';
import { distance, FONT, label, ring } from '../ui';

export interface MenuItem {
  id: string;
  title: TextKey;
  color: number;
  start: () => Scene;
}

interface Tile {
  item: MenuItem;
  dwell: Dwell;
}

/** The column's place in the picture: from this far down... */
const COLUMN_TOP = 0.1;
/** ...to this far down (lower would need bending to the floor). */
const COLUMN_BOTTOM = 0.78;

/** Where each game's bubble goes (top to bottom in list order) and their radius. */
export function menuColumn(n: number, rect: Rect): { r: number; at: Pt[] } {
  const top = rect.y + rect.h * COLUMN_TOP;
  const bottom = rect.y + rect.h * COLUMN_BOTTOM;
  const step = n > 1 ? (bottom - top) / (n - 1) : 0;
  const r = Math.max(16, Math.min(n > 1 ? step * 0.42 : rect.h * 0.08, rect.w * 0.085));
  const x = rect.x + r * 1.3;
  const at: Pt[] = [];
  for (let i = 0; i < n; i++) at.push({ x, y: n > 1 ? top + step * i : (top + bottom) / 2 });
  return { r, at };
}

export class MenuScene implements Scene {
  readonly name = 'menu';
  private tiles: Tile[];
  private focus = 0;
  private age = 0;
  private chosen = false;
  private sinceSpoken = 0;
  /** A hand resting at the side never picks a game. */
  private readonly limbs = new Limbs();

  constructor(
    private readonly stage: Stage,
    items: MenuItem[],
    private readonly openCheck: () => Scene,
  ) {
    this.tiles = items.map((item) => ({ item, dwell: new Dwell(1500) }));
  }

  enter(): void {
    this.chosen = false;
    this.sinceSpoken = 0;
    this.stage.sound.speak('menu', 0);
    for (const t of this.tiles) t.dwell.reset();
  }

  private choose(tile: Tile): void {
    if (this.chosen) return;
    this.chosen = true;
    this.stage.sound.select();
    this.stage.go(tile.item.start());
  }

  update(frame: Frame): void {
    const { rect, body, dt } = frame;
    this.age += dt;
    // Remind every 20 s while nobody chooses.
    this.sinceSpoken += dt;
    if (this.sinceSpoken > 20) {
      this.sinceSpoken = 0;
      this.stage.sound.speak('menu', 0);
    }
    const { r, at } = menuColumn(this.tiles.length, rect);
    this.stage.debug({ menuX: Math.round(at[0].x), menuTop: Math.round(at[0].y), menuR: Math.round(r) });
    const hands = this.limbs.update(body, dt).hands;
    // each hand counts only for the nearest bubble it is over
    const hovered = new Set<number>();
    for (const hand of hands) {
      if (!hand) continue;
      let best = -1;
      let bestD = Infinity;
      at.forEach((p, i) => {
        const d = distance(hand, p);
        if (d <= r * 1.15 && d < bestD) {
          best = i;
          bestD = d;
        }
      });
      if (best >= 0) hovered.add(best);
    }
    this.tiles.forEach((tile, i) => {
      if (tile.dwell.update(hovered.has(i), dt * 1000, !hands[0] && !hands[1])) this.choose(tile);
    });
  }

  onKey(key: Key): void {
    const n = this.tiles.length;
    if (key === 'up') this.focus = Math.max(0, this.focus - 1);
    else if (key === 'down') this.focus = Math.min(n - 1, this.focus + 1);
    else if (key === 'ok' && this.stage.sound.ready) this.choose(this.tiles[this.focus]);
    else if (key === 'right') this.stage.go(this.openCheck());
  }

  render(ctx: CanvasRenderingContext2D, frame: Frame): void {
    const { width, height, rect } = frame;
    drawBody(ctx, frame.body, 0.35);
    const { r, at } = menuColumn(this.tiles.length, rect);
    const look = frame.body.hands[0] || frame.body.hands[1];
    const size = Math.max(20, r * 0.6);
    const maxW = Math.max(r * 2, rect.w * 0.42);
    this.tiles.forEach((tile, i) => {
      const bob = Math.sin(this.age * 2 + i) * r * 0.04;
      const p = { x: at[i].x, y: at[i].y + bob };
      drawCritter(ctx, { x: p.x, y: p.y, r, color: tile.item.color, kind: 'normal', stage: tile.dwell.progress > 0 ? 2 : 0, age: this.age, touched: false }, look);
      ring(ctx, p, r * 1.12, tile.dwell.progress, '#ffd600', Math.max(5, r * 0.12));
      if (i === this.focus) ring(ctx, p, r * 1.3, 0, '#fff', 3);
      // the name beside its bubble, shrunk to fit
      const text = t(tile.item.title);
      let s = size;
      ctx.font = '800 ' + Math.round(s) + 'px ' + FONT;
      const w = ctx.measureText(text).width;
      if (w > maxW) s = Math.max(14, (s * maxW) / w);
      label(ctx, text, p.x + r * 1.45, p.y, s, '#fff', 'left');
    });
    label(ctx, t('menu.title'), width / 2, height * 0.9, height * 0.04, '#ffd600');
    if (!this.stage.sound.ready) label(ctx, t('hint.sound'), width / 2, height * 0.94, height * 0.028, '#ffd600');
    label(ctx, t('menu.remote'), width / 2, height * 0.975, height * 0.024, 'rgba(255,255,255,0.8)');
  }
}
