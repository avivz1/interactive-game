// Puts the child in front of the game's animated background, on the phone: the
// camera frame is cut out with MediaPipe's silhouette mask and drawn over the
// backdrop on a canvas whose stream is sent to the TV instead of the camera.
// The TV's old browser does nothing new: it just plays the video.

import { drawBackdrop, type Backdrop } from './backdrops';
import type { MaskFrame } from './pose';

/** Long side of the picture sent to the TV (the sender caps it at the same size). */
const MAX_LONG_SIDE = 960;
/** Without a fresh silhouette for this long, the plain camera picture is shown (the child never disappears). */
const MASK_STALE_MS = 400;
/** Mask values below LOW are background, above HIGH are the child; between is a soft edge. */
const LOW = 0.25;
const HIGH = 0.65;

type CaptureCanvas = HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream };

export function canComposite(): boolean {
  return typeof (document.createElement('canvas') as CaptureCanvas).captureStream === 'function';
}

export class Compositor {
  /** The composed picture as a video track (send it instead of the camera's). */
  readonly track: MediaStreamTrack;
  private readonly out: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly person = document.createElement('canvas');
  private readonly pctx: CanvasRenderingContext2D;
  private readonly maskCanvas = document.createElement('canvas');
  private readonly mctx: CanvasRenderingContext2D;
  private maskPixels: ImageData | null = null;
  private maskAt = 0;
  private backdrop: Backdrop | null = null;
  private lastDraw = 0;
  private readonly t0 = performance.now();

  constructor() {
    const out = document.createElement('canvas') as CaptureCanvas;
    out.width = 960;
    out.height = 540;
    this.out = out;
    this.ctx = out.getContext('2d')!;
    this.pctx = this.person.getContext('2d')!;
    this.mctx = this.maskCanvas.getContext('2d')!;
    // a frame is sent each time the canvas is drawn
    this.track = out.captureStream!().getVideoTracks()[0];
  }

  setBackdrop(b: Backdrop | null): void {
    this.backdrop = b;
  }

  /** Draws one frame from the camera `video` and its silhouette (null: none this frame). */
  render(video: HTMLVideoElement, mask: MaskFrame | null): void {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh || !this.backdrop) return;
    const k = Math.min(1, MAX_LONG_SIDE / Math.max(vw, vh));
    const w = Math.round(vw * k);
    const h = Math.round(vh * k);
    for (const c of [this.out, this.person]) {
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
    }
    const now = performance.now();
    const dt = this.lastDraw ? Math.min((now - this.lastDraw) / 1000, 0.1) : 1 / 30;
    this.lastDraw = now;
    if (mask) this.takeMask(mask, now);
    const x = this.ctx;
    if (!this.maskPixels || now - this.maskAt > MASK_STALE_MS) {
      x.drawImage(video, 0, 0, w, h);
      return;
    }
    // the child: camera frame, kept only where the silhouette is
    const p = this.pctx;
    p.globalCompositeOperation = 'source-over';
    p.clearRect(0, 0, w, h);
    p.drawImage(video, 0, 0, w, h);
    p.globalCompositeOperation = 'destination-in';
    p.filter = 'blur(2px)';
    p.drawImage(this.maskCanvas, 0, 0, w, h);
    p.filter = 'none';
    p.globalCompositeOperation = 'source-over';
    drawBackdrop(x, this.backdrop, w, h, (now - this.t0) / 1000, dt);
    x.drawImage(this.person, 0, 0);
  }

  private takeMask(mask: MaskFrame, now: number): void {
    const { width, height, data } = mask;
    if (data.length < width * height) return;
    if (this.maskCanvas.width !== width || this.maskCanvas.height !== height || !this.maskPixels) {
      this.maskCanvas.width = width;
      this.maskCanvas.height = height;
      this.maskPixels = this.mctx.createImageData(width, height);
      const px = this.maskPixels.data;
      for (let i = 0; i < px.length; i += 4) px[i] = px[i + 1] = px[i + 2] = 255;
    }
    const px = this.maskPixels.data;
    const span = HIGH - LOW;
    for (let i = 0, j = 3; i < width * height; i++, j += 4) {
      const v = (data[i] - LOW) / span;
      px[j] = v <= 0 ? 0 : v >= 1 ? 255 : v * 255;
    }
    this.mctx.putImageData(this.maskPixels, 0, 0);
    this.maskAt = now;
  }

  stop(): void {
    this.track.stop();
    this.backdrop = null;
  }
}
