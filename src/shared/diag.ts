// Connection log: what the TV or the phone saw while connecting (its own and
// the other device's network addresses, every connection state, and at the end
// which address pairs were tried and whether replies came back). Uploaded so a
// failed connection can be understood from both sides.

import { BUILD } from './build';
import { apiFetch } from './http';
import { RTC_CONFIG, waitForIceGathering } from './rtc';

const MAX_LINES = 380;
const MAX_LINE = 480;

/** One ICE candidate line, short: "host udp 192.168.1.5:54321" (an mDNS name when the browser hides the address). */
export function describeCandidate(line: string): string {
  const m = /candidate:\S+ (\d+) (\S+) \d+ (\S+) (\d+) typ (\S+)(?:.*?raddr (\S+) rport (\d+))?/.exec(line);
  if (!m) return line.slice(0, 120);
  const [, component, protocol, address, port, type, raddr] = m;
  return `${type} ${protocol.toLowerCase()} ${address}:${port}${component !== '1' ? ' c' + component : ''}${raddr ? ' from ' + raddr : ''}`;
}

/** The candidates in an SDP, short. */
export function sdpCandidates(sdp: string): string[] {
  return sdp
    .split(/\r?\n/)
    .filter((l) => l.indexOf('a=candidate:') === 0)
    .map(describeCandidate);
}

/** The connection credentials in an SDP (they must match on both sides): "ufrag ab12 pwd 24 chars". */
export function sdpIce(sdp: string): string {
  const ufrags = Array.from(new Set((sdp.match(/a=ice-ufrag:(\S+)/g) || []).map((l) => l.slice(12))));
  const pwd = /a=ice-pwd:(\S+)/.exec(sdp);
  const lite = /a=ice-lite/.test(sdp) ? ' ice-lite' : '';
  return `ufrag ${ufrags.join('/') || 'none'} pwd ${pwd ? pwd[1].length + ' chars' : 'none'}${lite}`;
}

type StatsLike = { type: string; id: string; [key: string]: unknown };

const str = (v: unknown) => (v === undefined || v === null ? '-' : String(v));

export class ConnLog {
  readonly lines: string[] = [];
  private readonly t0 = Date.now();
  private sampler: ReturnType<typeof setInterval> | null = null;
  private seenCandidates = new Set<string>();

  constructor(readonly side: 'tv' | 'phone') {
    const nav = navigator as Navigator & { connection?: { type?: string; effectiveType?: string } };
    this.add(`${side} ${new Date().toISOString()} build ${BUILD}`);
    this.add('ua ' + navigator.userAgent);
    if (nav.connection) this.add(`network type ${str(nav.connection.type)} / ${str(nav.connection.effectiveType)}`);
    this.add(`page ${location.host} lang ${navigator.language} screen ${screen.width}x${screen.height}`);
  }

  add(msg: string): void {
    if (this.lines.length >= MAX_LINES) return;
    this.lines.push(`+${Date.now() - this.t0}ms ${msg}`.slice(0, MAX_LINE));
  }

  /** Logs the connection's own events: states, each address found, gathering errors. */
  watch(pc: RTCPeerConnection): void {
    pc.addEventListener('icegatheringstatechange', () => this.add('gathering ' + pc.iceGatheringState));
    pc.addEventListener('iceconnectionstatechange', () => {
      const st = pc.iceConnectionState;
      this.add('ice ' + st);
      // While trying, a snapshot every 3 s: which address pairs are tried and whether checks
      // go out, come in and get answers (the browser drops these records once it gives up).
      if (st === 'checking' && !this.sampler) {
        let n = 0;
        this.sampler = setInterval(() => {
          if (++n > 8 || pc.iceConnectionState === 'closed') return this.stopSampling();
          void this.stats(pc, 'at ' + n * 3 + 's ');
        }, 3000);
      }
      if (st === 'connected' || st === 'completed' || st === 'closed') this.stopSampling();
    });
    pc.addEventListener('connectionstatechange', () => this.add('connection ' + pc.connectionState));
    pc.addEventListener('signalingstatechange', () => this.add('signaling ' + pc.signalingState));
    pc.addEventListener('icecandidate', (e: RTCPeerConnectionIceEvent) => {
      this.add(e.candidate && e.candidate.candidate ? 'own address ' + describeCandidate(e.candidate.candidate) : 'own addresses done');
    });
    pc.addEventListener('icecandidateerror', (e: Event) => {
      const err = e as Event & { errorCode?: number; errorText?: string; url?: string; address?: string; port?: number };
      this.add(`address error ${str(err.errorCode)} ${str(err.errorText)} ${str(err.url)} ${str(err.address)}:${str(err.port)}`);
    });
  }

  private stopSampling(): void {
    if (this.sampler) clearInterval(this.sampler);
    this.sampler = null;
  }

  /** Every address pair tried, whether checks were sent, received and answered, and the chosen one. */
  async stats(pc: RTCPeerConnection, label = 'end '): Promise<void> {
    let report: RTCStatsReport;
    try {
      report = await pc.getStats();
    } catch (err) {
      this.add('stats failed ' + String(err));
      return;
    }
    const list: StatsLike[] = [];
    report.forEach((r: StatsLike) => list.push(r));
    const byId: Record<string, StatsLike> = {};
    for (const r of list) byId[r.id] = r;
    const cand = (r: StatsLike | undefined) =>
      r ? `${str(r.candidateType)} ${str(r.protocol)} ${str(r.address !== undefined ? r.address : r.ip)}:${str(r.port)}${r.networkType ? ' ' + str(r.networkType) : ''}` : '?';
    for (const r of list) {
      if (r.type !== 'local-candidate' && r.type !== 'remote-candidate') continue;
      const line = `${r.type === 'local-candidate' ? 'own' : 'other'} candidate ${cand(r)}`;
      // each candidate once (snapshots repeat them)
      if (this.seenCandidates.has(line)) continue;
      this.seenCandidates.add(line);
      this.add(label + line);
    }
    let pairs = 0;
    for (const r of list) {
      if (r.type !== 'candidate-pair') continue;
      pairs++;
      this.add(
        `${label}pair ${str(r.state)}${r.nominated ? ' nominated' : ''}: ${cand(byId[String(r.localCandidateId)])} -> ${cand(byId[String(r.remoteCandidateId)])}` +
          ` checks sent ${str(r.requestsSent)} answered ${str(r.responsesReceived)}, got ${str(r.requestsReceived)} answered ${str(r.responsesSent)}` +
          ` bytes ${str(r.bytesSent)}/${str(r.bytesReceived)} rtt ${str(r.currentRoundTripTime)}`,
      );
    }
    if (pairs === 0) this.add(label + 'no address pairs');
    for (const r of list) {
      if (r.type === 'transport') this.add(`${label}transport ice ${str(r.iceState)} role ${str(r.iceRole)} dtls ${str(r.dtlsState)} ufrag ${str(r.iceLocalUsernameFragment)} chosen ${str(r.selectedCandidatePairId)}`);
    }
    this.add(`${label}states ice ${pc.iceConnectionState} connection ${pc.connectionState} gathering ${pc.iceGatheringState}`);
  }

  /** Sends the log to the server; returns the code it is kept under (null when that fails). */
  async upload(sid: string, token: string): Promise<string | null> {
    try {
      const res = await apiFetch<{ code: string }>('/api/diag/' + sid, { method: 'POST', body: { log: this.lines }, token, timeoutMs: 5000 });
      return res.code;
    } catch {
      return null;
    }
  }
}

/**
 * Self-test: this browser connects to itself over its own network address.
 * If that fails, the device (its browser or system) blocks local connections
 * at all; if it works while the two devices can't reach each other, the
 * traffic is lost between them (the router, or a device refusing others).
 */
export async function selfTest(log: ConnLog, timeoutMs = 6000): Promise<void> {
  const t0 = Date.now();
  let a: RTCPeerConnection | null = null;
  let b: RTCPeerConnection | null = null;
  try {
    a = new RTCPeerConnection(RTC_CONFIG);
    b = new RTCPeerConnection(RTC_CONFIG);
    const ch = a.createDataChannel('self');
    const opened = new Promise<boolean>((resolve) => {
      ch.onopen = () => resolve(true);
      setTimeout(() => resolve(false), timeoutMs);
    });
    // whole descriptions with all addresses (no trickling between the two)
    await a.setLocalDescription(await a.createOffer());
    await waitForIceGathering(a, 2500);
    const offer = a.localDescription ? a.localDescription.sdp : '';
    await b.setRemoteDescription({ type: 'offer', sdp: offer });
    await b.setLocalDescription(await b.createAnswer());
    await waitForIceGathering(b, 2500);
    const answer = b.localDescription ? b.localDescription.sdp : '';
    await a.setRemoteDescription({ type: 'answer', sdp: answer });
    const ok = await opened;
    log.add(`self-test ${ok ? 'ok' : 'FAILED'} in ${Date.now() - t0}ms, own addresses: ${sdpCandidates(offer).join(', ') || 'none'}`);
    await log.stats(a, 'self ');
  } catch (err) {
    log.add('self-test error ' + String(err));
  } finally {
    for (const pc of [a, b]) {
      try {
        if (pc) pc.close();
      } catch {
        // already closed
      }
    }
  }
}
