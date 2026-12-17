import { Button } from '@radix-ui/themes';
import { Mic } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useAccount } from '../../hooks/useAccount.js';
import {
  accountErrorMessage,
  narrationDiscard,
  narrationFinish,
  narrationStart,
  narrationStatus,
  narrationStop,
  type NarrationStatus,
} from '../../lib/tauriBridge.js';

/** How often the time and level are read while recording. Nothing is polled otherwise. */
const POLL_MS = 250;

const clock = (ms: number): string => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Record yourself talking about your world; it is transcribed on the server like any other narration. */
export function Narrate({ maxFileBytes, onAdded }: { maxFileBytes: number; onAdded: () => void }) {
  const { status: account } = useAccount();
  const [state, setState] = useState<NarrationStatus | null>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const phase = state?.phase ?? 'idle';
  const recording = useRef(false);
  recording.current = phase === 'recording';

  const look = useCallback(
    () => narrationStatus().then(setState, (e) => setError(accountErrorMessage(e))),
    [],
  );
  useEffect(() => {
    void look();
  }, [look]);
  useEffect(() => {
    if (phase !== 'recording') return;
    const timer = setInterval(() => void look(), POLL_MS);
    return () => clearInterval(timer);
  }, [phase, look]);
  // The microphone never stays open behind a panel that has been closed. What was said is kept.
  useEffect(
    () => () => {
      if (recording.current) void narrationStop();
    },
    [],
  );

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (e) {
      setError(accountErrorMessage(e));
    } finally {
      await look();
      setBusy(false);
    }
  }

  const add = () =>
    run(async () => {
      await narrationFinish(account?.campaignId ?? '');
      onAdded();
    });

  const problem = error ?? state?.error;
  const recordingNow = phase === 'recording';
  return (
    <div className="vtt-lore-record" data-state={phase}>
      <div className="vtt-lore-rings">
        <span />
        <span />
        <span />
        <button
          type="button"
          className="vtt-lore-mic"
          aria-label={recordingNow ? 'Stop' : 'Record'}
          disabled={busy || phase === 'ready'}
          onClick={() =>
            void run(recordingNow ? narrationStop : () => narrationStart(maxFileBytes))
          }
        >
          {recordingNow ? <span className="vtt-lore-stop" /> : <Mic size={36} />}
        </button>
      </div>
      {recordingNow ? (
        <>
          <span className="vtt-lore-clock" role="timer">
            {clock(state?.elapsedMs ?? 0)}
          </span>
          <meter min={0} max={1} value={state?.level ?? 0} aria-label="Microphone level" />
          <span className="vtt-muted">Recording. Click to stop.</span>
        </>
      ) : phase === 'ready' ? (
        <>
          <span className="vtt-muted">
            Narration of {clock(state?.elapsedMs ?? 0)}, not added yet.
          </span>
          <div className="vtt-form-row">
            <Button size="2" loading={busy} onClick={() => void add()}>
              {error ? 'Try again' : 'Add'}
            </Button>
            <Button
              size="2"
              variant="soft"
              color="gray"
              disabled={busy}
              onClick={() => void run(narrationDiscard)}
            >
              Discard
            </Button>
          </div>
        </>
      ) : (
        <span className="vtt-muted">Click to record. Talk about your world.</span>
      )}
      {problem && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {problem}
        </div>
      )}
    </div>
  );
}
