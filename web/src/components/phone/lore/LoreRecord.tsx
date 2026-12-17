import { Button, Flex, Text } from '@radix-ui/themes';
import { Icon } from '@vtt-chat-app/ui-kit';
import { useCallback, useEffect, useRef, useState } from 'react';

import { recordingName } from '../../../lib/phone/lore.js';
import { startRecording, type Recording } from '../../../lib/phone/recorder.js';

const clock = (ms: number) =>
  `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/**
 * The big record button. Tap to talk, tap to stop; stopping hands the recording over at once. If the page is hidden
 * (a call, the lock button) or left, the recording is stopped and handed over too, so nothing said is lost.
 */
export function LoreRecord({ onRecorded }: { onRecorded: (file: File) => void }) {
  const [state, setState] = useState<'idle' | 'starting' | 'recording' | 'paused'>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string>();
  const current = useRef<Recording | null>(null);
  const alive = useRef(true);
  const deliver = useRef(onRecorded);
  deliver.current = onRecorded;

  const finish = useCallback(async () => {
    const recording = current.current;
    current.current = null;
    if (!recording) return;
    if (alive.current) setState('idle');
    const audio = await recording.stop();
    if (audio)
      deliver.current(
        new File([audio], recordingName(new Date(), audio.type), { type: audio.type }),
      );
  }, []);

  async function start() {
    setError(undefined);
    setState('starting');
    try {
      const recording = await startRecording();
      if (!alive.current) return recording.discard();
      current.current = recording;
      setElapsed(0);
      setState('recording');
    } catch (e) {
      setState('idle');
      setError(
        e instanceof DOMException && e.name === 'NotAllowedError'
          ? 'The microphone is blocked for this site. Allow it in your browser and try again.'
          : e instanceof Error && e.message.includes('HTTPS')
            ? 'Recording needs HTTPS. Open this site with https:// and try again.'
            : "Couldn't open the microphone.",
      );
    }
  }

  useEffect(() => {
    alive.current = true;
    const hidden = () => {
      if (document.visibilityState === 'hidden') void finish();
    };
    document.addEventListener('visibilitychange', hidden);
    return () => {
      alive.current = false;
      document.removeEventListener('visibilitychange', hidden);
      void finish();
    };
  }, [finish]);

  const active = state === 'recording' || state === 'paused';
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setElapsed(current.current?.elapsedMs() ?? 0), 250);
    // Keep the screen on while someone is talking into it; a browser without the lock just dims as usual.
    let lock: { release(): Promise<void> } | undefined;
    let over = false;
    navigator.wakeLock?.request('screen').then(
      (l) => {
        if (over) void l.release();
        else lock = l;
      },
      () => undefined,
    );
    return () => {
      over = true;
      clearInterval(timer);
      void lock?.release();
    };
  }, [active]);

  function pause() {
    if (state === 'paused') {
      current.current?.resume();
      setState('recording');
    } else {
      current.current?.pause();
      setState('paused');
    }
  }

  function discard() {
    current.current?.discard();
    current.current = null;
    setState('idle');
  }

  return (
    <Flex direction="column" align="center" gap="2" className="lore-record" data-state={state}>
      <div className="lore-rings">
        <span />
        <span />
        <span />
        <button
          type="button"
          className="lore-mic"
          aria-label={active ? 'Stop recording and add it' : 'Start recording'}
          disabled={state === 'starting'}
          onClick={() => void (active ? finish() : start())}
        >
          {active ? <span className="lore-stop" /> : <Icon name="mic" size={40} />}
        </button>
      </div>
      {active ? (
        <>
          <Text size="8" className="lore-clock" role="timer">
            {clock(elapsed)}
          </Text>
          <Text size="2" color="gray">
            {state === 'paused' ? 'Paused. Tap the button to stop and add it.' : 'Tap to stop'}
          </Text>
          <Flex gap="2" mt="2">
            <Button size="3" variant="soft" color="gray" onClick={pause}>
              {state === 'paused' ? 'Carry on' : 'Pause'}
            </Button>
            <Button size="3" variant="soft" color="gray" onClick={discard}>
              Discard
            </Button>
          </Flex>
        </>
      ) : (
        <Text size="2" color="gray">
          Tap to record
        </Text>
      )}
      {error && (
        <Text size="2" color="red" role="alert" align="center">
          {error}
        </Text>
      )}
    </Flex>
  );
}
