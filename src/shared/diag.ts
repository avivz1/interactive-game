// Connection log: what the TV or the phone saw while connecting (its own and
// the other device's network addresses, every connection state, and at the end
// which address pairs were tried and whether replies came back). Uploaded so a
// failed connection can be understood from both sides.

import { apiFetch } from './http';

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

type StatsLike = { type: string; id: string; [key: string]: unknown };

const str = (v: unknown) => (v === undefined || v === null ? '-' : String(v));

export class ConnLog {
  readonly lines: string[] = [];
  private readonly t0 = Date.now();

  constructor(readonly side: 'tv' | 'phone') {
    const nav = navigator as Navigator & { connection?: { type?: string; effectiveType?: string } };
    this.add(`${side} ${new Date().toISOString()}`);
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
    pc.addEventListener('iceconnectionstatechange', () => this.add('ice ' + pc.iceConnectionState));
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

  /** At the end: every address pair tried, whether checks were answered, and the chosen one. */
  async stats(pc: RTCPeerConnection): Promise<void> {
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
      if (r.type === 'local-candidate' || r.type === 'remote-candidate') this.add(`${r.type === 'local-candidate' ? 'own' : 'other'} candidate ${cand(r)}`);
    }
    for (const r of list) {
      if (r.type !== 'candidate-pair') continue;
      this.add(
        `pair ${str(r.state)}${r.nominated ? ' nominated' : ''}: ${cand(byId[String(r.localCandidateId)])} -> ${cand(byId[String(r.remoteCandidateId)])}` +
          ` checks sent ${str(r.requestsSent)} answered ${str(r.responsesReceived)}, got ${str(r.requestsReceived)} answered ${str(r.responsesSent)}` +
          ` bytes ${str(r.bytesSent)}/${str(r.bytesReceived)} rtt ${str(r.currentRoundTripTime)}`,
      );
    }
    for (const r of list) {
      if (r.type === 'transport') this.add(`transport ice ${str(r.iceState)} dtls ${str(r.dtlsState)} chosen ${str(r.selectedCandidatePairId)}`);
    }
    this.add(`states ice ${pc.iceConnectionState} connection ${pc.connectionState} gathering ${pc.iceGatheringState}`);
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
