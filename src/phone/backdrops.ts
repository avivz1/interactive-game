// Animated backgrounds drawn on the phone behind the cut-out child, one per game
// (approved by the owner 2026-12-16). Each is drawn on a 1280x720 design canvas,
// scaled to cover the camera picture. Code-drawn: free, sharp and light.

type Ctx = CanvasRenderingContext2D;

export interface Backdrop {
  /** Draws one frame; `t` in seconds, `dt` seconds since the last frame. */
  draw(x: Ctx, t: number, dt: number): void;
}

const W = 1280;
const H = 720;
const R = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];

function vgrad(x: Ctx, top: string, bottom: string): void {
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
}

function circle(x: Ctx, cx: number, cy: number, r: number): void {
  x.beginPath();
  x.arc(cx, cy, r, 0, Math.PI * 2);
  x.fill();
}

/** 1 - Tickle Pop: candy meadow with drifting clouds, butterflies and flowers. */
function candyMeadow(): Backdrop {
  const clouds = Array.from({ length: 5 }, (_, i) => ({ x: i * 300, y: R(60, 200), s: R(10, 25), k: R(0.7, 1.2) }));
  const flies = Array.from({ length: 7 }, () => ({ x: R(0, W), y: R(150, 500), p: R(0, 6), s: R(30, 60), c: pick(['#ff7eb6', '#ffd23f', '#b388ff', '#7ee8fa']) }));
  const flowers = Array.from({ length: 22 }, () => ({ x: R(0, W), y: R(600, 700), c: pick(['#ff7eb6', '#fff', '#ffd23f', '#b388ff']), p: R(0, 6) }));
  return {
    draw(x, t, dt) {
      vgrad(x, '#ffd6ec', '#c9f0ff');
      x.fillStyle = '#fff4b8';
      circle(x, 1120, 110, 60 + Math.sin(t * 2) * 4);
      x.fillStyle = 'rgba(255,255,255,0.9)';
      for (const cl of clouds) {
        cl.x += cl.s * dt;
        if (cl.x > W + 150) cl.x = -200;
        for (const [ox, oy, r] of [[0, 0, 40], [40, -15, 50], [90, 0, 40], [45, 15, 40]]) circle(x, cl.x + ox * cl.k, cl.y + oy * cl.k, r * cl.k);
      }
      x.fillStyle = '#a8e6a1';
      x.beginPath();
      x.moveTo(0, H);
      x.lineTo(0, 560);
      for (let i = 0; i <= W; i += 20) x.lineTo(i, 540 + Math.sin(i * 0.006 + 1) * 40);
      x.lineTo(W, H);
      x.fill();
      x.fillStyle = '#7dd87a';
      x.beginPath();
      x.moveTo(0, H);
      x.lineTo(0, 620);
      for (let i = 0; i <= W; i += 20) x.lineTo(i, 610 + Math.sin(i * 0.009) * 25);
      x.lineTo(W, H);
      x.fill();
      for (const f of flowers) {
        const sw = Math.sin(t * 2 + f.p) * 4;
        x.strokeStyle = '#4caf50';
        x.lineWidth = 4;
        x.beginPath();
        x.moveTo(f.x, f.y + 20);
        x.lineTo(f.x + sw, f.y);
        x.stroke();
        x.fillStyle = f.c;
        for (let k = 0; k < 5; k++) circle(x, f.x + sw + Math.cos(k * 1.26) * 9, f.y + Math.sin(k * 1.26) * 9, 7);
        x.fillStyle = '#ffb300';
        circle(x, f.x + sw, f.y, 5);
      }
      for (const b of flies) {
        b.x += b.s * dt;
        if (b.x > W + 30) b.x = -30;
        const by = b.y + Math.sin(t * 1.5 + b.p) * 30;
        const fl = Math.abs(Math.sin(t * 12 + b.p));
        x.fillStyle = b.c;
        x.beginPath();
        x.ellipse(b.x - 8, by, 12 * fl + 2, 10, 0, 0, Math.PI * 2);
        x.ellipse(b.x + 8, by, 12 * fl + 2, 10, 0, 0, Math.PI * 2);
        x.fill();
        x.fillStyle = '#333';
        x.fillRect(b.x - 2, by - 8, 4, 16);
      }
    },
  };
}

/** 2 - Draw & Alive: notebook paper with wiggling crayon doodles and stars. */
function notebookPaper(): Backdrop {
  const cols = ['#ff5d5d', '#3d8bff', '#2fbf71', '#ffb300', '#b05cff'];
  const stars = Array.from({ length: 14 }, () => ({ x: R(40, W - 40), y: R(40, H - 40), c: pick(cols), p: R(0, 6), r: R(12, 22) }));
  const doodles = [
    { x: 170, y: 180, k: 'sun' },
    { x: 1100, y: 170, k: 'cloud' },
    { x: 180, y: 560, k: 'cat' },
    { x: 1090, y: 560, k: 'heart' },
    { x: 330, y: 360, k: 'spiral' },
    { x: 950, y: 360, k: 'spiral' },
  ];
  const star = (x: Ctx, s: (typeof stars)[number], t: number) => {
    const sc = 1 + Math.sin(t * 3 + s.p) * 0.25;
    x.save();
    x.translate(s.x, s.y);
    x.rotate(t * 0.5 + s.p);
    x.scale(sc, sc);
    x.strokeStyle = s.c;
    x.lineWidth = 4;
    x.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? s.r * 0.45 : s.r;
      const a = (i * Math.PI) / 5;
      x.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    x.closePath();
    x.stroke();
    x.restore();
  };
  const doodle = (x: Ctx, d: (typeof doodles)[number], t: number) => {
    x.save();
    x.translate(d.x, d.y + Math.sin(t * 1.5 + d.x) * 8);
    x.rotate(Math.sin(t * 1.2 + d.y) * 0.08);
    x.lineWidth = 6;
    x.lineCap = 'round';
    x.lineJoin = 'round';
    if (d.k === 'sun') {
      x.strokeStyle = '#ffb300';
      x.beginPath();
      x.arc(0, 0, 40, 0, Math.PI * 2);
      x.stroke();
      for (let i = 0; i < 10; i++) {
        const a = i * 0.628 + t * 0.6;
        x.beginPath();
        x.moveTo(Math.cos(a) * 55, Math.sin(a) * 55);
        x.lineTo(Math.cos(a) * 75, Math.sin(a) * 75);
        x.stroke();
      }
      x.beginPath();
      x.arc(-13, -8, 4, 0, Math.PI * 2);
      x.arc(13, -8, 4, 0, Math.PI * 2);
      x.stroke();
      x.beginPath();
      x.arc(0, 6, 18, 0.3, 2.8);
      x.stroke();
    } else if (d.k === 'cloud') {
      x.strokeStyle = '#3d8bff';
      x.beginPath();
      x.arc(-40, 0, 30, 1.6, 4.8);
      x.arc(0, -20, 40, 3.5, 6);
      x.arc(45, 0, 30, 4.5, 1.6);
      x.closePath();
      x.stroke();
    } else if (d.k === 'cat') {
      x.strokeStyle = '#b05cff';
      x.beginPath();
      x.arc(0, 0, 45, 0, Math.PI * 2);
      x.stroke();
      x.beginPath();
      x.moveTo(-38, -25);
      x.lineTo(-30, -70);
      x.lineTo(-8, -44);
      x.moveTo(38, -25);
      x.lineTo(30, -70);
      x.lineTo(8, -44);
      x.stroke();
      const bl = Math.sin(t * 2) > 0.95 ? 1 : 8;
      x.beginPath();
      x.ellipse(-15, -5, 4, bl, 0, 0, Math.PI * 2);
      x.ellipse(15, -5, 4, bl, 0, 0, Math.PI * 2);
      x.stroke();
      x.beginPath();
      x.moveTo(-50, 10);
      x.lineTo(-80, 5);
      x.moveTo(50, 10);
      x.lineTo(80, 5);
      x.stroke();
    } else if (d.k === 'heart') {
      const s = 1 + Math.sin(t * 4) * 0.1;
      x.scale(s, s);
      x.strokeStyle = '#ff5d5d';
      x.beginPath();
      x.moveTo(0, 30);
      x.bezierCurveTo(-60, -10, -30, -55, 0, -25);
      x.bezierCurveTo(30, -55, 60, -10, 0, 30);
      x.stroke();
    } else {
      x.strokeStyle = '#2fbf71';
      x.beginPath();
      for (let a = 0; a < 14; a += 0.2) x.lineTo(Math.cos(a + t) * a * 3.2, Math.sin(a + t) * a * 3.2);
      x.stroke();
    }
    x.restore();
  };
  return {
    draw(x, t) {
      x.fillStyle = '#fffdf5';
      x.fillRect(0, 0, W, H);
      x.strokeStyle = '#cfe3ff';
      x.lineWidth = 2;
      for (let y = 60; y < H; y += 40) {
        x.beginPath();
        x.moveTo(0, y);
        x.lineTo(W, y);
        x.stroke();
      }
      x.strokeStyle = '#ffb3b3';
      x.beginPath();
      x.moveTo(90, 0);
      x.lineTo(90, H);
      x.stroke();
      for (const s of stars) star(x, s, t);
      for (const d of doodles) doodle(x, d, t);
    },
  };
}

/** 3 - Freeze Dance: disco stage with spotlights, a disco ball and a glowing floor. */
function discoStage(): Backdrop {
  const cols = ['#ff4fa3', '#ffd23f', '#4fd1ff', '#8b5cff', '#3ddc84'];
  return {
    draw(x, t) {
      x.fillStyle = '#1b1035';
      x.fillRect(0, 0, W, H);
      x.fillStyle = '#2a1850';
      for (let i = 0; i < W; i += 80) x.fillRect(i, 0, 40, 470);
      x.fillStyle = '#ff4fa3';
      x.fillRect(0, 0, W, 18);
      for (let i = 0; i < W; i += 60) {
        x.fillStyle = Math.floor(t * 4 + i / 60) % 2 ? '#ffd23f' : '#fff';
        circle(x, i + 30, 9, 6);
      }
      x.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 4; i++) {
        const ox = 160 + i * 320;
        const a = Math.sin(t * 0.9 + i * 1.7) * 0.5;
        x.fillStyle = cols[i] + '33';
        x.beginPath();
        x.moveTo(ox, 20);
        x.lineTo(ox + Math.sin(a) * 900 - 110, H);
        x.lineTo(ox + Math.sin(a) * 900 + 110, H);
        x.closePath();
        x.fill();
      }
      x.globalCompositeOperation = 'source-over';
      const fy = 470;
      const rows = 5;
      const n = 10;
      for (let r = 0; r < rows; r++) {
        const y0 = fy + (r * (H - fy)) / rows;
        const y1 = fy + ((r + 1) * (H - fy)) / rows;
        for (let k = 0; k < n; k++) {
          const on = (Math.floor(t * 2) + r + k) % 3 === 0;
          x.fillStyle = on ? cols[(r + k) % 5] : '#2b1f4a';
          x.fillRect((k * W) / n + 2, y0 + 2, W / n - 4, y1 - y0 - 4);
        }
      }
      x.save();
      x.translate(640, 90);
      x.strokeStyle = '#ccc';
      x.lineWidth = 3;
      x.beginPath();
      x.moveTo(0, -90);
      x.lineTo(0, -45);
      x.stroke();
      x.fillStyle = '#bfc6d6';
      circle(x, 0, 0, 45);
      x.beginPath();
      x.arc(0, 0, 45, 0, Math.PI * 2);
      x.clip();
      for (let a = -45; a < 45; a += 12)
        for (let b = -45; b < 45; b += 12) {
          const sh = (Math.sin(t * 6 + a * 0.3 + b * 0.2) + 1) / 2;
          x.fillStyle = sh > 0.85 ? '#fff' : sh > 0.5 ? '#e6ebf5' : '#9aa4ba';
          x.fillRect(a + ((t * 30) % 12), b, 10, 10);
        }
      x.restore();
      x.globalAlpha = 0.7;
      for (let i = 0; i < 18; i++) {
        const a = t * 0.8 + i * 0.35;
        const d = 150 + ((i * 53) % 400);
        x.fillStyle = cols[i % 5];
        circle(x, 640 + Math.cos(a) * d * 1.6, 200 + Math.sin(a) * d * 0.5, 5);
      }
      x.globalAlpha = 1;
    },
  };
}

/** 4 - Mirror Monster: twilight monster forest with glowing mushrooms, fireflies and peeking eyes. */
function monsterForest(): Backdrop {
  const flies = Array.from({ length: 30 }, () => ({ x: R(0, W), y: R(150, 620), p: R(0, 6), s: R(0.3, 0.8) }));
  const shrooms: ReadonlyArray<[number, number, number, string]> = [
    [120, 640, 1.2, '#ff6fb5'],
    [260, 660, 0.8, '#6fe3ff'],
    [1010, 650, 1.1, '#b98cff'],
    [1160, 640, 0.9, '#ff6fb5'],
    [400, 670, 0.6, '#ffd23f'],
    [880, 670, 0.7, '#6fe3ff'],
  ];
  const eyes: ReadonlyArray<[number, number]> = [[200, 520], [1080, 500], [350, 560], [930, 545]];
  const trees: ReadonlyArray<[number, number]> = [[60, 1], [230, 0.8], [1050, 0.9], [1220, 1.1]];
  return {
    draw(x, t) {
      vgrad(x, '#3b2a7a', '#6a4bb0');
      x.fillStyle = '#fff6c9';
      circle(x, 1000, 120, 55);
      x.fillStyle = '#3b2a7a';
      circle(x, 1022, 108, 50);
      for (let i = 0; i < 40; i++) {
        x.fillStyle = 'rgba(255,255,255,' + (0.4 + 0.4 * Math.sin(t * 2 + i)) + ')';
        x.fillRect((i * 137) % W, (i * 71) % 260, 3, 3);
      }
      x.fillStyle = '#2b1f5c';
      x.beginPath();
      x.moveTo(0, H);
      for (let i = 0; i <= W; i += 20) x.lineTo(i, 470 + Math.sin(i * 0.005) * 40);
      x.lineTo(W, H);
      x.fill();
      for (const [tx, k] of trees) {
        x.fillStyle = '#24184d';
        x.fillRect(tx - 15 * k, 300, 30 * k, 400);
        x.fillStyle = '#3e2d86';
        circle(x, tx, 280, 110 * k);
        circle(x, tx - 60 * k, 320, 70 * k);
        circle(x, tx + 60 * k, 320, 70 * k);
      }
      x.fillStyle = '#2f6b4f';
      x.beginPath();
      x.moveTo(0, H);
      x.lineTo(0, 640);
      for (let i = 0; i <= W; i += 30) x.lineTo(i, 640 + Math.sin(i * 0.03) * 10);
      x.lineTo(W, H);
      x.fill();
      for (const [ex, ey] of eyes) {
        x.fillStyle = '#2a6e4a';
        x.beginPath();
        x.arc(ex, ey + 20, 55, Math.PI, 0);
        x.fill();
        const bl = Math.sin(t * 1.3 + ex) > 0.92 ? 1 : 9;
        x.fillStyle = '#fff';
        x.beginPath();
        x.ellipse(ex - 14, ey, 8, bl, 0, 0, Math.PI * 2);
        x.ellipse(ex + 14, ey, 8, bl, 0, 0, Math.PI * 2);
        x.fill();
        x.fillStyle = '#222';
        circle(x, ex - 14 + Math.sin(t) * 3, ey, 3);
        circle(x, ex + 14 + Math.sin(t) * 3, ey, 3);
      }
      for (const [sx, sy, k, col] of shrooms) {
        x.fillStyle = '#f3e9ff';
        x.fillRect(sx - 8 * k, sy - 40 * k, 16 * k, 40 * k);
        x.globalAlpha = 0.75 + 0.25 * Math.sin(t * 2 + sx);
        x.fillStyle = col;
        x.beginPath();
        x.arc(sx, sy - 40 * k, 38 * k, Math.PI, 0);
        x.fill();
        x.globalAlpha = 1;
        x.fillStyle = '#fff';
        circle(x, sx - 12 * k, sy - 55 * k, 5 * k);
        circle(x, sx + 14 * k, sy - 50 * k, 4 * k);
      }
      for (const f of flies) {
        const a = 0.4 + 0.6 * Math.abs(Math.sin(t * 2 + f.p));
        x.fillStyle = 'rgba(255,240,140,' + a + ')';
        circle(x, f.x + Math.sin(t * f.s + f.p) * 40, f.y + Math.cos(t * f.s * 1.3 + f.p) * 30, 4);
      }
    },
  };
}

/** 5 - Bubble Beat: underwater with fish, seaweed, light rays and rising bubbles. */
function underwater(): Backdrop {
  const bubbles = Array.from({ length: 40 }, () => ({ x: R(0, W), y: R(0, H), r: R(4, 16), s: R(30, 90), p: R(0, 6) }));
  const fishCols = ['#ff8a3d', '#ffd23f', '#ff5d8f', '#7ee8fa', '#b388ff', '#ff8a3d'];
  const fish = fishCols.map((c, i) => ({ x: R(0, W), y: R(120, 520), s: R(40, 90) * (i % 2 ? 1 : -1), c, k: R(0.8, 1.3) }));
  const weeds = Array.from({ length: 14 }, (_, i) => ({ x: 40 + i * 92 + R(-20, 20), h: R(120, 260), c: i % 2 ? '#2fbf71' : '#1f9d5a', p: R(0, 6) }));
  return {
    draw(x, t, dt) {
      vgrad(x, '#1fa2d6', '#0a3d78');
      x.globalAlpha = 0.12;
      x.fillStyle = '#fff';
      for (let i = 0; i < 5; i++) {
        const cx = 200 + i * 230 + Math.sin(t * 0.4 + i) * 60;
        x.beginPath();
        x.moveTo(cx - 30, 0);
        x.lineTo(cx + 30, 0);
        x.lineTo(cx + 140, H);
        x.lineTo(cx + 40, H);
        x.closePath();
        x.fill();
      }
      x.globalAlpha = 1;
      x.fillStyle = '#e8c98a';
      x.beginPath();
      x.moveTo(0, H);
      x.lineTo(0, 650);
      for (let i = 0; i <= W; i += 40) x.lineTo(i, 650 + Math.sin(i * 0.02) * 12);
      x.lineTo(W, H);
      x.fill();
      x.lineCap = 'round';
      for (const w of weeds) {
        x.strokeStyle = w.c;
        x.lineWidth = 14;
        x.beginPath();
        x.moveTo(w.x, 665);
        for (let k = 1; k <= 6; k++) x.lineTo(w.x + Math.sin(t * 1.5 + w.p + k * 0.6) * k * 5, 665 - (w.h * k) / 6);
        x.stroke();
      }
      for (const f of fish) {
        f.x += f.s * dt;
        if (f.x > W + 80) f.x = -80;
        if (f.x < -80) f.x = W + 80;
        x.save();
        x.translate(f.x, f.y + Math.sin(t * 2 + f.x * 0.01) * 8);
        x.scale(f.s > 0 ? f.k : -f.k, f.k);
        x.fillStyle = f.c;
        x.beginPath();
        x.ellipse(0, 0, 34, 18, 0, 0, Math.PI * 2);
        x.fill();
        const w = Math.sin(t * 10) * 6;
        x.beginPath();
        x.moveTo(-28, 0);
        x.lineTo(-56, -16 + w);
        x.lineTo(-56, 16 + w);
        x.closePath();
        x.fill();
        x.fillStyle = '#fff';
        circle(x, 16, -5, 6);
        x.fillStyle = '#123';
        circle(x, 18, -5, 3);
        x.restore();
      }
      x.strokeStyle = 'rgba(255,255,255,0.75)';
      x.lineWidth = 2.5;
      for (const b of bubbles) {
        b.y -= b.s * dt;
        if (b.y < -20) {
          b.y = H + 20;
          b.x = R(0, W);
        }
        const bx = b.x + Math.sin(t * 2 + b.p) * 10;
        x.beginPath();
        x.arc(bx, b.y, b.r, 0, Math.PI * 2);
        x.stroke();
        x.fillStyle = 'rgba(255,255,255,0.5)';
        circle(x, bx - b.r * 0.35, b.y - b.r * 0.35, b.r * 0.25);
      }
    },
  };
}

/** 6 - Boop to Transform: sunny jungle with swaying palms, a nest, falling leaves and birds. */
function sunnyJungle(): Backdrop {
  const leaves = Array.from({ length: 18 }, () => ({ x: R(0, W), y: R(0, H), s: R(25, 60), p: R(0, 6), c: pick(['#4caf50', '#8bc34a', '#ffb74d']) }));
  const birds = Array.from({ length: 4 }, () => ({ x: R(0, W), y: R(80, 260), s: R(60, 110) }));
  const palm = (x: Ctx, px: number, k: number, t: number) => {
    x.save();
    x.translate(px, 690);
    x.rotate(Math.sin(t * 0.8 + px) * 0.06);
    x.strokeStyle = '#8d6e3f';
    x.lineWidth = 26 * k;
    x.lineCap = 'round';
    x.beginPath();
    x.moveTo(0, 0);
    x.quadraticCurveTo(20 * k, -200 * k, 0, -400 * k);
    x.stroke();
    x.translate(0, -400 * k);
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI / 2 + (i - 2.5) * 0.55 + Math.sin(t * 1.2 + i) * 0.05;
      x.fillStyle = i % 2 ? '#2e9e4f' : '#3cb95e';
      x.save();
      x.rotate(a + Math.PI / 2);
      x.beginPath();
      x.ellipse(0, -90 * k, 30 * k, 95 * k, 0, 0, Math.PI * 2);
      x.fill();
      x.restore();
    }
    x.restore();
  };
  return {
    draw(x, t, dt) {
      vgrad(x, '#ffe29a', '#bff0c8');
      x.save();
      x.translate(640, 140);
      x.rotate(t * 0.2);
      x.fillStyle = 'rgba(255,200,60,0.25)';
      for (let i = 0; i < 12; i++) {
        x.rotate(Math.PI / 6);
        x.beginPath();
        x.moveTo(0, 0);
        x.lineTo(-30, -700);
        x.lineTo(30, -700);
        x.fill();
      }
      x.restore();
      x.fillStyle = '#ffc93c';
      circle(x, 640, 140, 70);
      x.fillStyle = '#7cc576';
      x.beginPath();
      x.moveTo(0, H);
      for (let i = 0; i <= W; i += 20) x.lineTo(i, 520 + Math.sin(i * 0.004 + 2) * 50);
      x.lineTo(W, H);
      x.fill();
      x.strokeStyle = '#5a3e2b';
      x.lineWidth = 4;
      for (const b of birds) {
        b.x += b.s * dt;
        if (b.x > W + 40) b.x = -40;
        const f = Math.sin(t * 10 + b.y) * 10;
        x.beginPath();
        x.moveTo(b.x - 18, b.y - f);
        x.quadraticCurveTo(b.x - 8, b.y - 5, b.x, b.y);
        x.quadraticCurveTo(b.x + 8, b.y - 5, b.x + 18, b.y - f);
        x.stroke();
      }
      palm(x, 110, 1, t);
      palm(x, 1170, 1.1, t);
      palm(x, 280, 0.7, t);
      palm(x, 1000, 0.75, t);
      x.fillStyle = '#4fa84a';
      x.beginPath();
      x.moveTo(0, H);
      x.lineTo(0, 650);
      for (let i = 0; i <= W; i += 24) x.lineTo(i, 650 - ((i / 24) % 2 ? 18 : 0));
      x.lineTo(W, H);
      x.fill();
      x.fillStyle = '#b5874a';
      x.beginPath();
      x.ellipse(640, 675, 200, 30, 0, 0, Math.PI * 2);
      x.fill();
      x.strokeStyle = '#8d6532';
      x.lineWidth = 4;
      for (let i = 0; i < 10; i++) {
        x.beginPath();
        x.moveTo(460 + i * 38, 660);
        x.lineTo(490 + i * 38, 690);
        x.stroke();
      }
      for (const l of leaves) {
        l.y += l.s * dt;
        if (l.y > H + 20) {
          l.y = -20;
          l.x = R(0, W);
        }
        x.save();
        x.translate(l.x + Math.sin(t * 1.5 + l.p) * 30, l.y);
        x.rotate(Math.sin(t * 2 + l.p));
        x.fillStyle = l.c;
        x.beginPath();
        x.ellipse(0, 0, 12, 6, 0, 0, Math.PI * 2);
        x.fill();
        x.restore();
      }
    },
  };
}

/** The background for each game, by the TV scene's name. */
export const BACKDROPS: Readonly<Record<string, () => Backdrop>> = {
  'tickle-pop': candyMeadow,
  'draw-alive': notebookPaper,
  'freeze-dance': discoStage,
  'mirror-monster': monsterForest,
  'bubble-beat': underwater,
  'boop-transform': sunnyJungle,
};

/** Draws `b` covering a `w` x `h` canvas (the design is 1280x720, cropped to fit). */
export function drawBackdrop(x: Ctx, b: Backdrop, w: number, h: number, t: number, dt: number): void {
  const s = Math.max(w / W, h / H);
  x.save();
  x.translate((w - W * s) / 2, (h - H * s) / 2);
  x.scale(s, s);
  b.draw(x, t, dt);
  x.restore();
}
