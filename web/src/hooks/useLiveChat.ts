import { useEffect, useRef } from 'react';

import { ApiError, checkSession } from '../lib/api.js';
import { chatHistory } from '../lib/phone/phoneApi.js';
import { usePhoneStore } from '../lib/phone/phoneStore.js';
import { type SayOptions, LiveSocket, socketUrl } from '../lib/phone/socket.js';

/** How often, while the page is in view, to ask whether the server still answers; and how long to wait. */
const SERVER_CHECK_MS = 30_000;
const SERVER_ANSWER_MS = 8_000;

/**
 * Keeps the open campaign's chat live: loads the recent history, opens the connection, and hands its
 * events to the store. Returns a sender that reports whether the line went out.
 */
export function useLiveChat(campaignId: string, onRevoked: () => void) {
  const socket = useRef<LiveSocket>(undefined);
  const revoked = useRef(onRevoked);
  revoked.current = onRevoked;

  useEffect(() => {
    const store = usePhoneStore.getState();
    let current = true;
    chatHistory(campaignId)
      .then((lines) => {
        if (current) store.addLines(lines);
      })
      .catch(() => undefined);
    const live = new LiveSocket({
      url: socketUrl(window.location),
      campaignId,
      onEvent: (t, d) => usePhoneStore.getState().onFrame(t, d),
      onState: (s) => usePhoneStore.getState().setLive(s),
      onRevoked: () => revoked.current(),
      // A refused upgrade looks like any failed connect to a browser; only the server can say the cookie is dead.
      sessionAlive: () =>
        checkSession().then(
          () => true,
          (error: unknown) => !(error instanceof ApiError && error.status === 401),
        ),
      // Any answer from the server itself counts; a gateway error means nothing is behind the proxy.
      reachable: () =>
        fetch('/api/auth/me', { signal: AbortSignal.timeout(SERVER_ANSWER_MS) }).then(
          (r) => r.status < 500,
          () => false,
        ),
    });
    socket.current = live;
    live.start();
    const checking = setInterval(() => {
      if (document.visibilityState === 'visible') void live.check();
    }, SERVER_CHECK_MS);
    // A phone that was asleep reconnects when the page comes back, not after the next timer.
    const wake = () => {
      if (document.visibilityState === 'visible' && usePhoneStore.getState().live === 'offline') {
        live.stop();
        live.start();
      }
    };
    document.addEventListener('visibilitychange', wake);
    return () => {
      current = false;
      clearInterval(checking);
      document.removeEventListener('visibilitychange', wake);
      live.stop();
      socket.current = undefined;
    };
  }, [campaignId]);

  return (text: string, o?: SayOptions): boolean => socket.current?.say(text, o) ?? false;
}
