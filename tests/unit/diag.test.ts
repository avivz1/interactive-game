import { beforeEach, describe, expect, it } from 'vitest';
import type { JoinResponse, PairResponse } from '../../src/shared/api';
import { describeCandidate, sdpCandidates, sdpIce } from '../../src/shared/diag';
import { DIAG_TTL_SEC } from '../../server/diag';
import { handle, type Deps } from '../../server/router';
import { MemoryStore } from '../../server/store';

const OFFER = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n';

let clock = 1_000_000;
let deps: Deps;
beforeEach(() => {
  clock = 1_000_000;
  deps = { store: new MemoryStore(() => clock), now: () => clock, ipSalt: 'test' };
});

async function call(path: string, opts: { method?: string; body?: unknown; token?: string; ip?: string } = {}) {
  const headers: Record<string, string> = { 'x-forwarded-for': opts.ip ?? '10.0.0.1' };
  if (opts.token) headers.authorization = 'Bearer ' + opts.token;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const res = await handle(new Request('http://test' + path, { method: opts.method ?? 'GET', headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined }), deps);
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

async function paired() {
  const tv = (await call('/api/pair', { method: 'POST', body: { offer: OFFER } })).json as PairResponse;
  const phone = (await call('/api/join', { method: 'POST', body: { code: tv.code } })).json as JoinResponse;
  return { tv, phone };
}

describe('connection logs', () => {
  it('keeps both sides logs under the pairing code, even after the session is closed', async () => {
    const { tv, phone } = await paired();
    const a = await call(`/api/diag/${tv.sid}`, { method: 'POST', body: { log: ['tv line'] }, token: tv.tvToken });
    expect(a.status).toBe(200);
    expect(a.json.code).toBe(tv.code);
    await call(`/api/session/${tv.sid}`, { method: 'DELETE', token: tv.tvToken });
    const b = await call(`/api/diag/${phone.sid}`, { method: 'POST', body: { log: ['phone line'] }, token: phone.phoneToken });
    expect(b.json.code).toBe(tv.code);
    const got = await call(`/api/diag/${tv.code}`);
    expect(got.status).toBe(200);
    expect(got.json.tv.log).toEqual(['tv line']);
    expect(got.json.phone.log).toEqual(['phone line']);
  });

  it('accepts logs only from the paired TV and phone', async () => {
    const { tv } = await paired();
    expect((await call(`/api/diag/${tv.sid}`, { method: 'POST', body: { log: ['x'] }, token: 'A'.repeat(22) })).status).toBe(401);
    expect((await call(`/api/diag/${tv.sid}`, { method: 'POST', body: { log: ['x'] } })).status).toBe(401);
    expect((await call(`/api/diag/${tv.sid}`, { method: 'POST', body: { log: 'x' }, token: tv.tvToken })).status).toBe(400);
  });

  it('forgets logs after an hour, and says so for unknown codes', async () => {
    const { tv } = await paired();
    await call(`/api/diag/${tv.sid}`, { method: 'POST', body: { log: ['x'] }, token: tv.tvToken });
    clock += (DIAG_TTL_SEC + 1) * 1000;
    expect((await call(`/api/diag/${tv.code}`)).status).toBe(404);
    expect((await call('/api/diag/123456')).status).toBe(404);
  });

  it('limits reading so codes cannot be guessed quickly', async () => {
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await call('/api/diag/' + String(100000 + i), { ip: '10.9.9.9' })).status;
    expect(last).toBe(429);
  });
});

describe('connection log lines', () => {
  it('describes candidates briefly', () => {
    expect(describeCandidate('candidate:1 1 udp 2122260223 192.168.1.5 54321 typ host generation 0')).toBe('host udp 192.168.1.5:54321');
    expect(describeCandidate('a=candidate:2 1 UDP 1686052607 5.6.7.8 4000 typ srflx raddr 192.168.1.5 rport 54321')).toBe('srflx udp 5.6.7.8:4000 from 192.168.1.5');
    expect(describeCandidate('candidate:3 1 udp 2122260223 0a1b2c3d-1111-2222-3333-444455556666.local 50000 typ host')).toBe('host udp 0a1b2c3d-1111-2222-3333-444455556666.local:50000');
    expect(sdpCandidates('v=0\r\na=candidate:1 1 udp 1 10.0.0.2 9 typ host\r\na=mid:0')).toEqual(['host udp 10.0.0.2:9']);
    expect(sdpIce('v=0\r\na=ice-ufrag:Ab12\r\na=ice-pwd:0123456789abcdefghijklmn\r\na=ice-ufrag:Ab12')).toBe('ufrag Ab12 pwd 24 chars');
    expect(sdpIce('v=0')).toBe('ufrag none pwd none');
  });
});
