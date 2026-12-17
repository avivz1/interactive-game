// The X in the top right corner of the camera picture during a game: a raised
// hand held on it for 3 seconds goes back to the menu. Its border fills as the
// hand holds. Too high for a small child to reach, it comes down within reach.

import type { Body, Pt } from '../shared/body';
import { LM } from '../shared/landmarks';
import type { Rect } from '../shared/mapping';
import { Dwell } from '../games/dwell';
import { distance, ring } from './ui';

/** How long a hand must stay on the X. */
export const LEAVE_HOLD_MS = 3000;
/** How far a raised hand reaches from its shoulder, in shoulder widths. */
const REACH = 1.6;

/** The X's radius for a camera picture. */
export function leaveRadius(rect: Rect): number {
  return Math.max(18, rect.h * 0.045);
}

/**
 * Where the X goes: the picture's top right corner, or, when that is out of a
 * raised hand's reach, the nearest reachable point toward it from the shoulder
 * on that side. Always inside the picture, and off `avoid`.
 */
export function leaveSpot(rect: Rect, body: Body, avoid: Rect | null = null): Pt {
  const r = leaveRadius(rect);
  const m = r * 1.5;
  const corner = { x: rect.x + rect.w - m, y: rect.y + m };
  const ls = body.points[LM.leftShoulder];
  const rs = body.points[LM.rightShoulder];
  let p = corner;
  if (ls && rs) {
    const shoulder = ls.x > rs.x ? ls : rs; // the one on the screen's right
    const d = distance(shoulder, corner);
    const max = body.shoulderWidth * REACH;
    if (d > max && d > 0) {
      const k = max / d;
      p = { x: shoulder.x + (corner.x - shoulder.x) * k, y: shoulder.y + (corner.y - shoulder.y) * k };
    }
  }
  const inside = (q: Pt): Pt => ({
    x: Math.max(rect.x + m, Math.min(rect.x + rect.w - m, q.x)),
    y: Math.max(rect.y + m, Math.min(rect.y + rect.h - m, q.y)),
  });
  p = inside(p);
  // never on the game's own area (the drawing board): above it, or else beside it
  const hits = (q: Pt) => !!avoid && q.x + m > avoid.x && q.x - m < avoid.x + avoid.w && q.y + m > avoid.y && q.y - m < avoid.y + avoid.h;
  if (avoid && hits(p)) {
    const above = inside({ x: p.x, y: avoid.y - m });
    p = hits(above) ? inside({ x: avoid.x + avoid.w + m, y: p.y }) : above;
  }
  return p;
}

export class LeaveButton {
  private readonly dwell = new Dwell(LEAVE_HOLD_MS);
  private at: Pt | null = null;
  private r = 0;

  reset(): void {
    this.dwell.reset();
    this.at = null;
  }

  get progress(): number {
    return this.dwell.progress;
  }

  /** Returns true once, when a hand has held the X long enough. `avoid`: an area of the game the X must not cover. */
  update(rect: Rect, body: Body, dt: number, avoid: Rect | null = null): boolean {
    this.r = leaveRadius(rect);
    const want = leaveSpot(rect, body, avoid);
    // follows the child gently (no jumping with every small move)
    const k = this.at ? Math.min(1, dt * 3) : 1;
    this.at = this.at ? { x: this.at.x + (want.x - this.at.x) * k, y: this.at.y + (want.y - this.at.y) * k } : want;
    const at = this.at;
    const hands = body.hands;
    const on = hands.some((h) => !!h && distance(h, at) <= this.r * 1.5);
    return this.dwell.update(on, dt * 1000, !hands[0] && !hands[1]);
  }

  render(ctx: CanvasRenderingContext2D): void {
    const at = this.at;
    if (!at) return;
    const r = this.r;
    ctx.save();
    ctx.fillStyle = 'rgba(11, 16, 32, 0.55)';
    ctx.beginPath();
    ctx.arc(at.x, at.y, r, 0, Math.PI * 2);
    ctx.fill();
    // the X
    const a = r * 0.42;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = Math.max(4, r * 0.18);
    ctx.beginPath();
    ctx.moveTo(at.x - a, at.y - a);
    ctx.lineTo(at.x + a, at.y + a);
    ctx.moveTo(at.x + a, at.y - a);
    ctx.lineTo(at.x - a, at.y + a);
    ctx.stroke();
    ctx.restore();
    // the border fills while a hand holds it
    ring(ctx, at, r, this.dwell.progress, '#ffd600', Math.max(5, r * 0.16));
  }
}
