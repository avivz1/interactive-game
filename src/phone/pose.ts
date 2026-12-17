// Body tracking on the phone. MediaPipe Pose runs on-device; only the 33 landmark
// coordinates leave the phone (to the TV). `?pose=synthetic` swaps in a fake
// dancing figure for tests and demos without a person in front of the camera.

import type * as Vision from '@mediapipe/tasks-vision';
import type { Landmark } from '../shared/landmarks';
import { LM, POSE_LANDMARK_COUNT } from '../shared/landmarks';
import { maskHasContent, readMaskTexture } from './mask-read';

declare const __MEDIAPIPE_VERSION__: string;

const MP_BASE = '/mediapipe/' + __MEDIAPIPE_VERSION__ + '/';
const MODEL_URLS = {
  lite: '/mediapipe/models/pose_landmarker_lite_f16_v1.task',
  full: '/mediapipe/models/pose_landmarker_full_f16_v1.task',
};
const MIN_INTERVAL_MS = 30; // ~33 Hz cap
/** Frames measured before deciding whether to switch models. */
const EVAL_FRAMES = 60;
/** Upgrade lite -> full when lite runs faster than this (ms per frame). */
const UPGRADE_MS = 30;
/** Fall back full -> lite when full is slower than this. */
const DOWNGRADE_MS = 45;
/** After falling back to lite, try full again this much later (the phone may have cooled down), doubling each time... */
const RETRY_FULL_MS = 60_000;
/** ...at most this many times in all. */
const MAX_FULL_TRIES = 3;
/**
 * Ways to read the silhouette, tried in order until one gives real values:
 * MediaPipe's decimal numbers, its 8-bit numbers, our own 8-bit read from the
 * graphics chip, and last MediaPipe on the processor (slower, but always readable).
 */
export const MASK_WAYS = ['f32', 'u8', 'gl', 'cpu'] as const;
export type MaskWay = (typeof MASK_WAYS)[number] | 'none';
/** A way is given up after this many frames with a body but an empty silhouette. */
const EMPTY_MASK_FRAMES = 15;

/** Detection, presence and tracking confidence (MediaPipe's default is 0.5): small or far players are found more often. */
const MIN_CONFIDENCE = 0.4;

/**
 * Which model to switch to after measuring `avgMs` per frame on `current`, or
 * null to stay. `fullDroppedAt`: when full was last given up (null: never);
 * `fullTries`: how often full has been tried.
 */
export function nextModel(current: PoseModel, avgMs: number, fullDroppedAt: number | null, now: number, fullTries = 0): PoseModel | null {
  if (current === 'full') return avgMs > DOWNGRADE_MS ? 'lite' : null;
  if (avgMs >= UPGRADE_MS || fullTries >= MAX_FULL_TRIES) return null;
  return fullDroppedAt === null || now - fullDroppedAt >= RETRY_FULL_MS * Math.pow(2, Math.max(0, fullTries - 1)) ? 'full' : null;
}

export type PoseModel = keyof typeof MODEL_URLS;

/** The child's silhouette for one frame: 0 (background) to 1 (person), row by row. */
export interface MaskFrame {
  data: Float32Array;
  width: number;
  height: number;
}

export type PoseHandler = (landmarks: Landmark[] | null, captureTime: number, mask: MaskFrame | null) => void;

export interface PoseSource {
  readonly name: 'mediapipe' | 'synthetic';
  start(video: HTMLVideoElement, onPose: PoseHandler): Promise<void>;
  /** Point tracking at a new video element/stream (camera switch). */
  setVideo(video: HTMLVideoElement): void;
  stop(): void;
  readonly fps: number;
  readonly inferMs: number;
  readonly model: PoseModel;
  /** Set true to receive the child's silhouette with each pose (costs a little time per frame). */
  wantMask: boolean;
}

type FrameMeta = { captureTime?: number };
type VideoWithFrames = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, meta: FrameMeta) => void) => number;
};

class RateMeter {
  private count = 0;
  private since = performance.now();
  value = 0;

  tick(): void {
    this.count++;
    const now = performance.now();
    if (now - this.since >= 1000) {
      this.value = (this.count * 1000) / (now - this.since);
      this.count = 0;
      this.since = now;
    }
  }
}

/**
 * Starts with the small 'lite' model (fast download, works everywhere), then
 * switches to the more accurate 'full' model if this phone is fast enough —
 * full tracks hands and heads at 2-3 m much better.
 */
export class MediaPipePose implements PoseSource {
  readonly name = 'mediapipe' as const;
  private vision: typeof Vision | null = null;
  private fileset: Awaited<ReturnType<typeof Vision.FilesetResolver.forVisionTasks>> | null = null;
  private landmarker: Vision.PoseLandmarker | null = null;
  private currentModel: PoseModel = 'lite';
  private framesOnModel = 0;
  private fullDroppedAt: number | null = null;
  private fullTries = 0;
  private switching = false;
  private video: VideoWithFrames | null = null;
  private onPose: PoseHandler | null = null;
  private running = false;
  private lastRun = 0;
  private lastTs = 0;
  private rate = new RateMeter();
  private avgInfer = 0;
  delegate: 'GPU' | 'CPU' = 'GPU';
  wantMask = false;
  /** How the silhouette is read now; `maskOk`: that way has given real values. */
  private maskWay: MaskWay = 'f32';
  private maskOk = false;
  private emptyMasks = 0;
  get fps(): number {
    return this.rate.value;
  }

  get inferMs(): number {
    return this.avgInfer;
  }

  get model(): PoseModel {
    return this.currentModel;
  }

  private create(model: PoseModel, delegate: 'GPU' | 'CPU'): Promise<Vision.PoseLandmarker> {
    return this.vision!.PoseLandmarker.createFromOptions(this.fileset!, {
      baseOptions: { modelAssetPath: MODEL_URLS[model], delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: MIN_CONFIDENCE,
      minPosePresenceConfidence: MIN_CONFIDENCE,
      minTrackingConfidence: MIN_CONFIDENCE,
      // the silhouette lets the phone put the game's background behind the child
      outputSegmentationMasks: true,
    });
  }

  async start(video: HTMLVideoElement, onPose: PoseHandler): Promise<void> {
    this.vision = (await import(/* @vite-ignore */ MP_BASE + 'vision_bundle.mjs')) as typeof Vision;
    this.fileset = await this.vision.FilesetResolver.forVisionTasks(MP_BASE + 'wasm');
    try {
      this.landmarker = await this.create('lite', 'GPU');
    } catch {
      this.delegate = 'CPU';
      this.landmarker = await this.create('lite', 'CPU');
    }
    this.onPose = onPose;
    this.running = true;
    this.setVideo(video);
  }

  /** Called after each frame: switch models when the measured speed says so. */
  private maybeSwitch(): void {
    if (this.switching || ++this.framesOnModel < EVAL_FRAMES) return;
    const now = performance.now();
    const next = nextModel(this.currentModel, this.avgInfer, this.fullDroppedAt, now, this.fullTries);
    if (!next) return;
    if (next === 'full') this.fullTries++;
    else this.fullDroppedAt = now;
    void this.swapTo(next);
  }

  private async swapTo(model: PoseModel): Promise<void> {
    this.switching = true;
    try {
      const next = await this.create(model, this.delegate);
      if (!this.running) {
        next.close();
        return;
      }
      const old = this.landmarker;
      this.landmarker = next;
      this.currentModel = model;
      this.framesOnModel = 0;
      this.avgInfer = 0;
      if (old) old.close();
    } catch {
      // keep the current model
    } finally {
      this.switching = false;
    }
  }

  setVideo(video: HTMLVideoElement): void {
    this.video = video as VideoWithFrames;
    if (this.running) this.schedule(this.video);
  }

  private schedule(video: VideoWithFrames): void {
    const step = (now: number, meta?: FrameMeta) => {
      if (!this.running || this.video !== video) return;
      if (typeof video.requestVideoFrameCallback === 'function') video.requestVideoFrameCallback(step);
      else requestAnimationFrame((t) => step(t));
      if (now - this.lastRun < MIN_INTERVAL_MS) return;
      this.detect(video, meta);
    };
    if (typeof video.requestVideoFrameCallback === 'function') video.requestVideoFrameCallback(step);
    else requestAnimationFrame((t) => step(t));
  }

  private detect(video: HTMLVideoElement, meta?: FrameMeta): void {
    if (!this.landmarker || !this.onPose || video.readyState < 2 || video.videoWidth === 0) return;
    const start = performance.now();
    this.lastRun = start;
    const captureTime = meta && typeof meta.captureTime === 'number' && meta.captureTime > 0 ? meta.captureTime : start;
    const ts = Math.max(this.lastTs + 1, start);
    this.lastTs = ts;
    let landmarks: Landmark[] | null = null;
    let mask: MaskFrame | null = null;
    try {
      const res = this.landmarker.detectForVideo(video, ts);
      const first = res.landmarks[0];
      if (first && first.length === POSE_LANDMARK_COUNT) {
        landmarks = first.map((p) => ({ x: p.x, y: p.y, visibility: p.visibility }));
      }
      const m = res.segmentationMasks && res.segmentationMasks[0];
      if (this.wantMask && landmarks && m) mask = this.readMask(m);
      if (typeof res.close === 'function') res.close();
    } catch {
      return;
    }
    const took = performance.now() - start;
    this.avgInfer = this.avgInfer === 0 ? took : this.avgInfer * 0.9 + took * 0.1;
    this.rate.tick();
    this.onPose(landmarks, captureTime, mask);
    this.maybeSwitch();
  }

  /**
   * The silhouette, read the current way. A way that keeps giving empty
   * silhouettes while a body is seen is dropped for the next one; until a way
   * has proved itself nothing is returned (the plain camera picture is shown).
   */
  private readMask(m: Vision.MPMask): MaskFrame | null {
    if (this.maskWay === 'none') return null;
    if (this.maskWay === 'cpu' && this.delegate === 'GPU') {
      if (!this.switching) {
        this.delegate = 'CPU';
        void this.swapTo(this.currentModel);
      }
      return null;
    }
    let mask: MaskFrame | null = null;
    try {
      if (this.maskWay === 'u8') {
        const b = m.getAsUint8Array();
        const data = new Float32Array(b.length);
        for (let i = 0; i < b.length; i++) data[i] = b[i] / 255;
        mask = { data, width: m.width, height: m.height };
      } else if (this.maskWay === 'gl' && m.hasWebGLTexture()) {
        const gl = m.canvas ? (m.canvas.getContext('webgl2') as WebGL2RenderingContext | null) : null;
        if (!gl) throw new Error('no webgl2 context');
        mask = readMaskTexture(gl, m.getAsWebGLTexture(), m.width, m.height);
      } else {
        // 'f32', 'cpu' (MediaPipe then hands out decimal numbers itself), or 'gl' without a texture
        // copy: the mask's memory is freed after this frame
        mask = { data: new Float32Array(m.getAsFloat32Array()), width: m.width, height: m.height };
      }
    } catch {
      mask = null;
    }
    if (this.maskOk) return mask;
    if (mask && maskHasContent(mask.data)) {
      this.maskOk = true;
      return mask;
    }
    if (++this.emptyMasks >= EMPTY_MASK_FRAMES) {
      this.emptyMasks = 0;
      const i = MASK_WAYS.indexOf(this.maskWay as (typeof MASK_WAYS)[number]);
      this.maskWay = i >= 0 && i < MASK_WAYS.length - 1 ? MASK_WAYS[i + 1] : 'none';
    }
    return null;
  }

  stop(): void {
    this.running = false;
    this.onPose = null;
    if (this.landmarker) this.landmarker.close();
    this.landmarker = null;
  }
}

/** A waving stick figure, in camera (un-mirrored) image coordinates. */
export function syntheticFigure(tSec: number): Landmark[] {
  const pts: Landmark[] = [];
  for (let i = 0; i < POSE_LANDMARK_COUNT; i++) pts.push({ x: 0.5, y: 0.2, visibility: 0 });
  const set = (i: number, x: number, y: number) => {
    pts[i] = { x, y, visibility: 0.99 };
  };
  const sway = Math.sin(tSec * 1.5) * 0.03;
  const wave = Math.sin(tSec * 4);
  set(LM.nose, 0.5 + sway, 0.2);
  set(LM.leftEar, 0.53 + sway, 0.19);
  set(LM.rightEar, 0.47 + sway, 0.19);
  set(LM.leftShoulder, 0.58 + sway, 0.33);
  set(LM.rightShoulder, 0.42 + sway, 0.33);
  // waving out to the side at chest height (below the menu's game bubbles)
  set(LM.leftElbow, 0.68 + sway, 0.36 - wave * 0.03);
  set(LM.leftWrist, 0.76 + sway, 0.36 - wave * 0.08);
  set(LM.rightElbow, 0.35 + sway, 0.43);
  set(LM.rightWrist, 0.33 + sway, 0.55 + wave * 0.03);
  set(LM.leftHip, 0.55, 0.6);
  set(LM.rightHip, 0.45, 0.6);
  set(LM.leftKnee, 0.56, 0.75);
  set(LM.rightKnee, 0.44, 0.75);
  set(LM.leftAnkle, 0.57, 0.9);
  set(LM.rightAnkle, 0.43, 0.9);
  return pts;
}

/**
 * The left hand's path for `?pose=synthetic&act=draw` (seconds, x, y before
 * mirroring): a round body, two ears and two legs, lifting the hand between
 * strokes with quick moves in and out, like a child drawing. Loops every 16 s.
 */
const DRAW_SCRIPT: ReadonlyArray<readonly [number, number, number]> = (() => {
  const rest = [0.72, 0.62] as const;
  const keys: Array<[number, number, number]> = [[0, rest[0], rest[1]], [2, rest[0], rest[1]]];
  // body: a loose circle
  const start = 2.4;
  for (let i = 0; i <= 24; i++) {
    const a = -Math.PI / 2 + (i / 24) * Math.PI * 2 * 1.04;
    keys.push([start + (i / 24) * 4, 0.5 + Math.cos(a) * 0.085, 0.27 + Math.sin(a) * 0.11]);
  }
  const strokes: Array<Array<[number, number]>> = [
    [[0.455, 0.18], [0.44, 0.1], [0.485, 0.165]],
    [[0.52, 0.165], [0.56, 0.1], [0.55, 0.18]],
    [[0.47, 0.375], [0.46, 0.47]],
    [[0.53, 0.375], [0.54, 0.47]],
  ];
  let t = start + 4;
  for (const stroke of strokes) {
    keys.push([t + 0.3, rest[0], rest[1]]); // quick move out of the board
    t += 0.9;
    keys.push([t, rest[0], rest[1]]);
    t += 0.3; // quick move in
    stroke.forEach((p, i) => keys.push([t + i * 0.6, p[0], p[1]]));
    t += (stroke.length - 1) * 0.6;
  }
  keys.push([t + 0.3, rest[0], rest[1]], [16, rest[0], rest[1]]);
  return keys;
})();

function drawScriptAt(tSec: number): [number, number] {
  const t = tSec % 16;
  for (let i = 1; i < DRAW_SCRIPT.length; i++) {
    const b = DRAW_SCRIPT[i];
    if (t <= b[0]) {
      const a = DRAW_SCRIPT[i - 1];
      const k = b[0] > a[0] ? (t - a[0]) / (b[0] - a[0]) : 1;
      return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    }
  }
  const last = DRAW_SCRIPT[DRAW_SCRIPT.length - 1];
  return [last[1], last[2]];
}

/** The synthetic figure dancing hard: bouncing with both arms waving (`act=dance`). */
export function syntheticDancer(tSec: number): Landmark[] {
  const pts = syntheticFigure(tSec);
  // bounces down (knees bending), never up: the head keeps its room at the top
  const bounce = Math.abs(Math.sin(tSec * 8)) * 0.04;
  const wave = Math.sin(tSec * 6) * 0.1;
  return pts.map((p, i) => {
    if (!p.visibility) return p;
    const arm = i === LM.leftWrist || i === LM.rightWrist ? wave : i === LM.leftElbow || i === LM.rightElbow ? wave * 0.5 : 0;
    return { x: p.x, y: p.y + bounce - arm, visibility: p.visibility };
  });
}

/**
 * The synthetic figure that, after 4 s, sweeps its hand quickly across the
 * chest every 2.5 s and brings it back slowly (`act=swipe`, for menu page tests).
 */
export function syntheticSwiper(tSec: number): Landmark[] {
  const pts = syntheticFigure(tSec);
  if (tSec < 4) return pts;
  const k = (tSec - 4) % 2.5;
  // quick sweep (0.35 s), slow way back (1.65 s), a short rest
  const f = k < 0.35 ? k / 0.35 : k < 2 ? 1 - (k - 0.35) / 1.65 : 0;
  const x = 0.72 - f * 0.4;
  pts[LM.leftElbow] = { x: x + 0.06, y: 0.42, visibility: 0.99 };
  pts[LM.leftWrist] = { x, y: 0.44, visibility: 0.99 };
  return pts;
}

/**
 * The synthetic figure that, after 11 s (by then the test has reached the
 * game), swings both arms in big circles up high and out to the sides
 * (`act=sweep`, for Boop to Transform tests).
 */
export function syntheticSweeper(tSec: number): Landmark[] {
  const pts = syntheticFigure(tSec);
  if (tSec < 11) return pts;
  const a = tSec * 2.4;
  const set = (i: number, x: number, y: number) => {
    pts[i] = { x, y, visibility: 0.99 };
  };
  // before mirroring: the figure's left arm is on the right of the picture
  for (const side of [1, -1]) {
    const sx = 0.5 + side * 0.08;
    const wx = sx + side * (0.08 + Math.cos(a) * 0.14);
    const wy = 0.27 + Math.sin(side > 0 ? a : a + Math.PI) * 0.17;
    set(side > 0 ? LM.leftElbow : LM.rightElbow, (sx + wx) / 2 + side * 0.02, (0.33 + wy) / 2);
    set(side > 0 ? LM.leftWrist : LM.rightWrist, wx, wy);
  }
  return pts;
}

/**
 * The synthetic figure that, after 11 s (by then the test has reached the game,
 * so raised hands can't pick a menu bubble), holds both arms up in a Y
 * (`act=armsup`, for Mirror Monster tests).
 */
export function syntheticArmsUp(tSec: number): Landmark[] {
  const pts = syntheticFigure(tSec);
  if (tSec < 11) return pts;
  const sway = Math.sin(tSec * 1.5) * 0.03;
  const set = (i: number, x: number, y: number) => {
    pts[i] = { x: x + sway, y, visibility: 0.99 };
  };
  // before mirroring: the figure's left arm is on the right of the picture
  set(LM.leftElbow, 0.64, 0.24);
  set(LM.leftWrist, 0.69, 0.14);
  set(LM.rightElbow, 0.36, 0.24);
  set(LM.rightWrist, 0.31, 0.14);
  return pts;
}

/**
 * The synthetic figure reaching both hands up and out toward the top corners,
 * as far as an arm goes (`act=leave`, for the X that leaves a game).
 */
export function syntheticLeaver(): Landmark[] {
  const pts = syntheticFigure(0);
  const reach = (shoulder: number, elbow: number, wrist: number, tx: number, ty: number) => {
    const s = pts[shoulder];
    const e = { x: s.x + (tx - s.x) * 0.45, y: s.y + (ty - s.y) * 0.45 };
    pts[elbow] = { x: e.x, y: e.y, visibility: 0.99 };
    // the palm sits past the wrist along the forearm: put the wrist so the palm lands on the target
    pts[wrist] = { x: (tx + 0.35 * e.x) / 1.35, y: (ty + 0.35 * e.y) / 1.35, visibility: 0.99 };
  };
  reach(LM.leftShoulder, LM.leftElbow, LM.leftWrist, 0.806, 0.17);
  reach(LM.rightShoulder, LM.rightElbow, LM.rightWrist, 0.194, 0.17);
  return pts;
}

/** The synthetic figure standing perfectly still (`act=still`, for Freeze Dance tests). */
export function syntheticStill(): Landmark[] {
  return syntheticFigure(0);
}

/** The synthetic figure drawing a creature with its left hand (for Draw & Alive tests). */
export function syntheticDrawer(tSec: number): Landmark[] {
  const pts = syntheticFigure(tSec);
  const [x, y] = drawScriptAt(tSec);
  // the palm is extended past the wrist along the forearm; place the wrist so the palm follows the path
  pts[LM.leftElbow] = { x: x + 0.04, y: y + 0.135, visibility: 0.99 };
  pts[LM.leftWrist] = { x: x + 0.0137, y: y + 0.035, visibility: 0.99 };
  return pts;
}

export class SyntheticPose implements PoseSource {
  readonly name = 'synthetic' as const;
  readonly inferMs = 0;
  readonly model: PoseModel = 'lite';
  wantMask = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private rate = new RateMeter();

  constructor(private readonly figure: (tSec: number) => Landmark[] = syntheticFigure) {}

  get fps(): number {
    return this.rate.value;
  }

  async start(_video: HTMLVideoElement, onPose: PoseHandler): Promise<void> {
    const t0 = performance.now();
    // tests read this to time the synthetic figure's scripted moves
    (window as unknown as { __synthStart?: number }).__synthStart = t0;
    this.timer = setInterval(() => {
      this.rate.tick();
      const now = performance.now();
      onPose(this.figure((now - t0) / 1000), now, null);
    }, 33);
  }

  setVideo(_video: HTMLVideoElement): void {
    // synthetic poses ignore the camera
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
