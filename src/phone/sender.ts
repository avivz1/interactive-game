// Phone side of the WebRTC link: answers the TV's offer and sends the camera.

import type { ConnLog } from '../shared/diag';
import { sdpCandidates, sdpIce } from '../shared/diag';
import { RTC_CONFIG, preferH264, waitForIceGathering } from '../shared/rtc';
import { checkRemoteSdp, stripGlobalIPv6 } from '../shared/sdp';

/** The offer points outside the local network, so the camera must not be sent. */
export class NotLocalError extends Error {
  constructor(reason: string) {
    super('Not a local-network TV (' + reason + ')');
    this.name = 'NotLocalError';
  }
}

const MAX_BITRATE = 2_500_000;
const MAX_LONG_SIDE = 960;

export class Sender {
  readonly pc = new RTCPeerConnection(RTC_CONFIG);
  pose: RTCDataChannel | null = null;
  ctl: RTCDataChannel | null = null;
  onCtlMessage: ((data: unknown) => void) | null = null;
  onChannelClose: (() => void) | null = null;
  private transceiver: RTCRtpTransceiver | null = null;

  constructor(private readonly log: ConnLog | null = null) {
    if (log) log.watch(this.pc);
    this.pc.addEventListener('datachannel', (e: RTCDataChannelEvent) => {
      const ch = e.channel;
      if (ch.label === 'pose') {
        ch.binaryType = 'arraybuffer';
        this.pose = ch;
      } else if (ch.label === 'ctl') {
        this.ctl = ch;
        ch.onmessage = (m) => this.onCtlMessage && this.onCtlMessage(m.data);
        ch.onclose = () => this.onChannelClose && this.onChannelClose();
      }
    });
  }

  /** Answers the TV's offer; refuses offers from devices outside the local network. */
  async answer(offer: string): Promise<string> {
    const checked = checkRemoteSdp(offer);
    if (this.log) {
      this.log.add('tv offer with: ' + (sdpCandidates(offer).join(', ') || 'no addresses') + ' | ' + sdpIce(offer));
      this.log.add(checked.ok ? 'kept: ' + (sdpCandidates(checked.sdp).join(', ') || 'none') : 'offer refused: ' + checked.reason);
    }
    if (!checked.ok) throw new NotLocalError(checked.reason);
    await this.pc.setRemoteDescription({ type: 'offer', sdp: checked.sdp });
    const tr = this.pc.getTransceivers().find((t) => t.receiver.track && t.receiver.track.kind === 'video');
    if (!tr) throw new Error('The TV did not ask for video.');
    tr.direction = 'sendonly';
    preferH264(tr);
    this.transceiver = tr;
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    await waitForIceGathering(this.pc, 2500);
    const sdp = this.pc.localDescription ? this.pc.localDescription.sdp : '';
    if (!sdp) throw new Error('Could not create an answer.');
    const sent = stripGlobalIPv6(sdp);
    if (this.log) this.log.add('answer sent with: ' + (sdpCandidates(sent).join(', ') || 'no addresses') + ' | ' + sdpIce(sent));
    return sent;
  }

  /** Starts (or switches) the video sent to the TV. Call only after the LAN check. */
  async setTrack(track: MediaStreamTrack | null): Promise<void> {
    if (!this.transceiver) throw new Error('Not negotiated');
    const sender = this.transceiver.sender;
    await sender.replaceTrack(track);
    if (!track) return;
    const s = track.getSettings();
    const longSide = Math.max(s.width || 1280, s.height || 720);
    const params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) return;
    params.encodings[0].maxBitrate = MAX_BITRATE;
    params.encodings[0].maxFramerate = 30;
    params.encodings[0].scaleResolutionDownBy = Math.max(1, longSide / MAX_LONG_SIDE);
    try {
      await sender.setParameters(params);
    } catch {
      // keep browser defaults
    }
  }

  channelsOpen(): boolean {
    return !!this.pose && this.pose.readyState === 'open' && !!this.ctl && this.ctl.readyState === 'open';
  }

  async waitForChannels(timeoutMs: number): Promise<boolean> {
    const until = performance.now() + timeoutMs;
    while (!this.channelsOpen()) {
      if (performance.now() > until) return false;
      await new Promise((r) => setTimeout(r, 100));
    }
    return true;
  }

  sendCtl(msg: object): void {
    if (this.ctl && this.ctl.readyState === 'open') this.ctl.send(JSON.stringify(msg));
  }

  close(): void {
    try {
      this.pc.close();
    } catch {
      // already closed
    }
  }
}
