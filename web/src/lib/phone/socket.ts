import type { ChatKind } from '@vtt-chat-app/shared';

import type { LiveState } from '../../types/phone.js';

/** Just enough of the browser's WebSocket for this class, so a test can stand in for it. */
export interface SocketLike {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event?: { code?: number }) => void) | null;
  onerror: (() => void) | null;
}

export interface LiveSocketOptions {
  url: string;
  campaignId: string;
  /** Every server frame after sign-in: its type and data. */
  onEvent: (type: string, data: unknown) => void;
  onState: (state: LiveState) => void;
  /** The server ended this sign-in (signed out elsewhere, or expired). */
  onRevoked: () => void;
  /**
   * Asked when a connection ends before it ever signed in. A browser cannot see why an upgrade failed (a 401 and
   * a dead network look the same), so this asks the server: `false` means the session is gone and there is no
   * point retrying; anything else (including a rejection) means "unknown", and the normal retry follows.
   */
  sessionAlive?: () => Promise<boolean>;
  /**
   * Whether the server still answers. A browser cannot see the server's pings, so after a power cut a socket looks
   * open for minutes; `check` asks this and drops the connection when the answer is no.
   */
  reachable?: () => Promise<boolean>;
  open?: (url: string) => SocketLike;
  /** Waits before a reconnect; tests pass their own. */
  schedule?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
}

/** The extras of a chat line; all optional. */
export interface SayOptions {
  to?: string;
  kind?: ChatKind;
  lang?: string;
  /** The DM speaking as a character (`/npc`); the server accepts it only from the DM. */
  speaker?: string;
}

const OPEN = 1;
/** The close code the server uses for "not signed in / signed out" (backend CloseCode.Unauthorized). */
const CLOSE_UNAUTHORIZED = 4401;
const PROTOCOL_VERSION = 1;
export const RETRY_MS = [1_000, 2_000, 5_000, 10_000, 30_000];

/**
 * The phone's live connection: wait to be signed in by the cookie, subscribe to one campaign, hand every event to the caller, and
 * come back by itself after a drop. It always asks for a fresh snapshot rather than replaying a gap,
 * because a phone is often asleep for minutes and the snapshot carries the recent chat anyway.
 */
export class LiveSocket {
  private socket: SocketLike | undefined;
  private attempt = 0;
  private timer: unknown;
  private stopped = false;
  private nextId = 0;
  private drop: (() => void) | undefined;

  constructor(private readonly o: LiveSocketOptions) {}

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer !== undefined) (this.o.cancel ?? clearTimeout)(this.timer as never);
    this.timer = undefined;
    const s = this.socket;
    this.socket = undefined;
    if (s) {
      s.onclose = null;
      s.close();
    }
  }

  /**
   * Sends a chat line (a whisper when `to` is set); false when the connection is not up (the caller keeps the
   * text). `kind` and `lang` are left off for an ordinary line, so old servers see what they always saw.
   */
  say(text: string, o: SayOptions = {}): boolean {
    return this.send('chat.message', {
      campaignId: this.o.campaignId,
      text,
      ...(o.to === undefined ? {} : { to: o.to }),
      ...(o.kind === undefined || o.kind === 'chat' ? {} : { kind: o.kind }),
      ...(o.lang === undefined ? {} : { lang: o.lang }),
      ...(o.speaker === undefined ? {} : { speaker: o.speaker }),
    });
  }

  /** Drops a connection that looks open to a server that no longer answers; the usual retry follows. */
  async check(): Promise<void> {
    const socket = this.socket;
    if (!socket || socket.readyState !== OPEN || !this.o.reachable) return;
    if ((await this.o.reachable()) || this.socket !== socket) return;
    socket.onclose = null;
    socket.close();
    this.drop?.();
  }

  private send(t: string, d: unknown): boolean {
    if (!this.socket || this.socket.readyState !== OPEN) return false;
    this.socket.send(JSON.stringify({ v: PROTOCOL_VERSION, t, id: `m${++this.nextId}`, d }));
    return true;
  }

  /** The session is over: stop for good (no retry) and tell the app, once. */
  private ended(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.o.onRevoked();
  }

  private connect(): void {
    this.o.onState('connecting');
    let signedIn = false;
    const socket = (this.o.open ?? ((url) => new WebSocket(url) as unknown as SocketLike))(
      this.o.url,
    );
    this.socket = socket;
    // No `auth` frame: the browser's session cookie went with the upgrade request (which the server only
    // honours from this site's own pages) and the server signs the connection in itself.
    socket.onopen = () => undefined;
    socket.onmessage = (event) => {
      let frame: { t?: unknown; d?: unknown };
      try {
        frame = JSON.parse(String(event.data)) as { t?: unknown; d?: unknown };
      } catch {
        return;
      }
      if (typeof frame.t !== 'string') return;
      if (frame.t === 'auth.ok') {
        this.attempt = 0;
        signedIn = true;
        this.send('resume', { campaignId: this.o.campaignId });
        this.o.onState('live');
        return;
      }
      if (frame.t === 'auth.revoked') {
        this.ended();
        return;
      }
      this.o.onEvent(frame.t, frame.d);
    };
    const retryLater = () => {
      // A newer connection (or retry) already exists: this one's answer arrived late.
      if (this.socket !== undefined || this.timer !== undefined) return;
      const wait = RETRY_MS[Math.min(this.attempt, RETRY_MS.length - 1)] ?? 30_000;
      this.attempt += 1;
      this.timer = (this.o.schedule ?? ((fn, ms) => setTimeout(fn, ms)))(() => {
        this.timer = undefined;
        if (!this.stopped) this.connect();
      }, wait);
    };
    const lost = (event?: { code?: number }) => {
      if (this.socket !== socket) return;
      this.socket = undefined;
      this.o.onState('offline');
      if (this.stopped) return;
      if (event?.code === CLOSE_UNAUTHORIZED) return this.ended();
      const probe = this.o.sessionAlive;
      if (signedIn || !probe) return retryLater();
      // Never got in: either the network, or a refused upgrade. Ask before spinning on a dead session.
      probe().then(
        (alive) => {
          if (this.stopped) return;
          if (alive) retryLater();
          else this.ended();
        },
        () => !this.stopped && retryLater(),
      );
    };
    this.drop = () => lost();
    socket.onclose = lost;
    socket.onerror = () => undefined; // a failed connect is followed by close, which retries
  }
}

/** `wss://host/ws` for an https page, `ws://host/ws` for http. */
export const socketUrl = (loc: { protocol: string; host: string }): string =>
  `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}/ws`;
