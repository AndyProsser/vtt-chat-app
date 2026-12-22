import { IconButton, Tooltip } from '@radix-ui/themes';
import { Mic, MicOff } from 'lucide-react';
import { memo, useCallback, useEffect, useState } from 'react';

import { useConnected } from '../hooks/useConnected.js';
import { useKeys } from '../hooks/useKeys.js';
import { useServerDown } from '../hooks/useServerDown.js';
import { useMicrophoneMuted } from '../hooks/useMicrophoneMuted.js';
import { onOfferConnect, setMicrophoneMuted } from '../lib/tauriBridge.js';
import { ConnectPrompt } from './ConnectPrompt.js';

/**
 * Icon-only mute control with a tooltip carrying the text detail. Three visual states: live (mic),
 * muted (mic with a slash), and "not in voice" (a dimmed mic, distinct from muted). Pressing it while not in
 * voice asks "Connect to Voice Channel?"; yes goes Online and opens the microphone.
 */
export const MuteIcon = memo(function MuteIcon() {
  const connected = useConnected();
  const muted = useMicrophoneMuted();
  // Voice runs through the server, so with it gone there is nothing to mute or join.
  // Muting is still allowed, so a mic that is live can always be closed; opening it waits for the server.
  const down = useServerDown() && (muted || !connected);
  const [asking, setAsking] = useState(false);
  const talkKey = useKeys()?.actions.find((a) => a.id === 'push-to-talk')?.key;

  // The unmute hotkey pressed while not in voice asks the same question.
  useEffect(() => {
    const unlisten = onOfferConnect(() => setAsking(true));
    return () => void unlisten.then((fn) => fn());
  }, []);

  const handleClick = useCallback(() => {
    if (!connected) {
      setAsking(true);
      return;
    }
    void setMicrophoneMuted(!muted).catch((err: unknown) => {
      console.error('[panels-ui] failed to set microphone mute state', err);
    });
  }, [connected, muted]);

  const label = down
    ? 'Mic unavailable: the server can’t be reached'
    : !connected
      ? 'Not in voice: click to join'
      : muted
        ? talkKey
          ? `Mic muted — hold ${talkKey} to talk`
          : 'Mic muted'
        : 'Mic live';

  return (
    <>
      <Tooltip content={label}>
        <IconButton
          type="button"
          size="1"
          variant="soft"
          color={muted || !connected ? 'gray' : 'green'}
          className={connected ? 'vtt-mute-icon' : 'vtt-mute-icon vtt-mute-icon-disconnected'}
          onClick={handleClick}
          disabled={down}
          aria-label={label}
        >
          {connected && muted ? (
            <MicOff size={14} aria-hidden="true" />
          ) : (
            <Mic size={14} aria-hidden="true" />
          )}
        </IconButton>
      </Tooltip>
      <ConnectPrompt open={asking} onOpenChange={setAsking} />
    </>
  );
});
