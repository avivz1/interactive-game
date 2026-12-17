// TEMPORARY debug logs: during a game the phone uploads a short log of the
// background cut-out (outline values, picture sizes, speed). It is kept for an
// hour under the pairing code, so whoever helps can read it with just that code.

import { safeEqual, sha256 } from './crypto.js';
import { ApiError } from './errors.js';
import { rateLimit, type Ctx } from './pairing.js';

export const DIAG_TTL_SEC = 60 * 60;
export const MAX_LOG_LINES = 400;
export const MAX_LINE_CHARS = 500;
export const DIAG_LIMITS = {
  savePerIp: { max: 150, windowSec: 600 },
  readPerIp: { max: 30, windowSec: 600 },
} as const;

/** Who may upload for a session (kept apart from the pairing record, which is deleted early). */
interface DiagAuth {
  code: string;
  tv: string;
  phone: string | null;
}

export interface DiagSide {
  sid: string;
  at: number;
  log: string[];
}

const keys = {
  auth: (sid: string) => `dg:${sid}`,
  // one key per side: the TV and the phone often upload at the same moment
  logs: (code: string, side: 'tv' | 'phone') => `dl:${code}:${side}`,
};

async function loadAuth(ctx: Ctx, sid: string): Promise<DiagAuth | null> {
  const raw = await ctx.store.get(keys.auth(sid));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as DiagAuth;
  } catch {
    return null;
  }
}

/** Called when the TV gets its code. */
export async function noteDiagTv(ctx: Ctx, sid: string, code: string, tvTokenHash: string): Promise<void> {
  const auth: DiagAuth = { code, tv: tvTokenHash, phone: null };
  await ctx.store.set(keys.auth(sid), JSON.stringify(auth), DIAG_TTL_SEC);
}

/** Called when a phone joins. */
export async function noteDiagPhone(ctx: Ctx, sid: string, phoneTokenHash: string): Promise<void> {
  const auth = await loadAuth(ctx, sid);
  if (!auth) return;
  auth.phone = phoneTokenHash;
  await ctx.store.set(keys.auth(sid), JSON.stringify(auth), DIAG_TTL_SEC);
}

function readLog(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_LOG_LINES) {
    throw new ApiError(400, 'bad_request', 'Missing or invalid log.');
  }
  return value.map((line) => {
    if (typeof line !== 'string') throw new ApiError(400, 'bad_request', 'Missing or invalid log.');
    return line.slice(0, MAX_LINE_CHARS);
  });
}

/** Stores one side's log; returns the pairing code to read it with. */
export async function saveDiag(ctx: Ctx, sid: string, token: string | null, body: Record<string, unknown>): Promise<{ code: string }> {
  await rateLimit(ctx, 'diagsave', ctx.client, DIAG_LIMITS.savePerIp.max, DIAG_LIMITS.savePerIp.windowSec);
  const auth = await loadAuth(ctx, sid);
  if (!auth) throw new ApiError(404, 'expired', 'This connection is too old to log.');
  const hash = token ? sha256(token) : '';
  const side = token && safeEqual(hash, auth.tv) ? 'tv' : token && auth.phone && safeEqual(hash, auth.phone) ? 'phone' : null;
  if (!side) throw new ApiError(401, 'unauthorized', 'Not allowed.');
  const log = readLog(body.log);
  const entry: DiagSide = { sid, at: ctx.now(), log };
  await ctx.store.set(keys.logs(auth.code, side), JSON.stringify(entry), DIAG_TTL_SEC);
  return { code: auth.code };
}

/** Both sides' logs for a pairing code (from the last hour). */
export async function readDiag(ctx: Ctx, code: string): Promise<{ tv: DiagSide | null; phone: DiagSide | null }> {
  await rateLimit(ctx, 'diagread', ctx.client, DIAG_LIMITS.readPerIp.max, DIAG_LIMITS.readPerIp.windowSec);
  const read = async (side: 'tv' | 'phone'): Promise<DiagSide | null> => {
    const raw = await ctx.store.get(keys.logs(code, side));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as DiagSide;
    } catch {
      return null;
    }
  };
  const tv = await read('tv');
  const phone = await read('phone');
  if (!tv && !phone) throw new ApiError(404, 'not_found', 'No log for this code (logs are kept for an hour).');
  return { tv, phone };
}
