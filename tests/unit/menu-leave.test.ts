import { describe, expect, it } from 'vitest';
import type { Body, Pt } from '../../src/shared/body';
import { LM } from '../../src/shared/landmarks';
import { menuColumn } from '../../src/tv/scenes/menu';
import { LeaveButton, leaveRadius, leaveSpot } from '../../src/tv/leave-button';

const rect = { x: 518, y: 0, w: 884, h: 1080 };

function body(cx: number, sy: number, s: number, hand: Pt | null = null): Body {
  const points: (Pt | null)[] = new Array(33).fill(null);
  points[LM.leftShoulder] = { x: cx + s / 2, y: sy };
  points[LM.rightShoulder] = { x: cx - s / 2, y: sy };
  return { points, hands: [hand, null], handsClamped: [false, false], head: { x: cx, y: sy - s * 0.75 }, headRadius: s * 0.45, shoulderWidth: s };
}

describe('menu column', () => {
  it('puts every game in one column on the left of the picture, apart and inside it', () => {
    const { r, at } = menuColumn(6, rect);
    expect(at).toHaveLength(6);
    for (const p of at) {
      expect(p.x).toBe(at[0].x);
      expect(p.x - r).toBeGreaterThanOrEqual(rect.x);
      expect(p.x).toBeLessThan(rect.x + rect.w * 0.25);
      expect(p.y - r).toBeGreaterThanOrEqual(rect.y);
      expect(p.y + r).toBeLessThanOrEqual(rect.y + rect.h);
    }
    for (let i = 1; i < at.length; i++) expect(at[i].y - at[i - 1].y).toBeGreaterThanOrEqual(r * 2);
  });
});

describe('leave X', () => {
  it('sits in the top right corner of the picture when a raised hand reaches it', () => {
    const r = leaveRadius(rect);
    const p = leaveSpot(rect, body(rect.x + rect.w - 300, 250, 250));
    expect(p).toEqual({ x: rect.x + rect.w - r * 1.5, y: rect.y + r * 1.5 });
  });

  it('comes down within reach of a small child far from the corner, staying in the picture', () => {
    const b = body(rect.x + rect.w / 2, 700, 120);
    const p = leaveSpot(rect, b);
    const shoulder = b.points[LM.leftShoulder]!;
    expect(Math.hypot(p.x - shoulder.x, p.y - shoulder.y)).toBeLessThanOrEqual(120 * 1.6 + 0.5);
    expect(p.x).toBeGreaterThan(shoulder.x);
    expect(p.y).toBeLessThan(shoulder.y);
  });

  it('never sits on the drawing board', () => {
    const b = body(rect.x + rect.w / 2, 420, 170);
    const board = { x: rect.x + rect.w / 2 - 238, y: 165, w: 476, h: 365 };
    const r = leaveRadius(rect);
    const p = leaveSpot(rect, b, board);
    const m = r * 1.5;
    const overlaps = p.x + m > board.x && p.x - m < board.x + board.w && p.y + m > board.y && p.y - m < board.y + board.h;
    expect(overlaps).toBe(false);
    expect(p.y).toBeLessThan(board.y);
  });

  it('goes back to the menu only after a hand holds it for 3 seconds', () => {
    const b0 = body(rect.x + rect.w - 300, 250, 250);
    const spot = leaveSpot(rect, b0);
    const on = body(rect.x + rect.w - 300, 250, 250, spot);
    const x = new LeaveButton();
    let done = false;
    for (let i = 0; i < 2.9 * 30; i++) done = x.update(rect, on, 1 / 30) || done;
    expect(done).toBe(false);
    expect(x.progress).toBeGreaterThan(0.9);
    for (let i = 0; i < 6 && !done; i++) done = x.update(rect, on, 1 / 30);
    expect(done).toBe(true);
    // a hand that leaves empties it again
    const away = new LeaveButton();
    for (let i = 0; i < 45; i++) away.update(rect, on, 1 / 30);
    for (let i = 0; i < 90; i++) away.update(rect, b0, 1 / 30);
    expect(away.progress).toBe(0);
  });
});
