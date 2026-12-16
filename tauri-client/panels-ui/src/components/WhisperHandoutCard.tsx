import { FileText, Paperclip } from 'lucide-react';
import { useEffect, useState } from 'react';

import { plainPreview } from '../lib/handoutTools.js';
import { showHandout } from '../lib/panelHost.js';
import { campaignApi, onSyncEvent } from '../lib/tauriBridge.js';
import type { WhisperCard } from '../types/index.js';

/** True once the server says the handout is not there (deleted or taken back); a network failure is not "gone". */
function useHandoutGone(id: string): boolean {
  const [gone, setGone] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    campaignApi('GET', `handouts/${id}`)
      .then(() => !cancelled && setGone(false))
      .catch((e: unknown) => {
        if (!cancelled && (e as { code?: string } | null)?.code === 'not_found') setGone(true);
      });
    return () => {
      cancelled = true;
    };
  }, [id, tick]);
  // Looks again only when a handout was removed, so a visible card never polls.
  useEffect(() => {
    const unlisten = onSyncEvent((e) => {
      if (e.t === 'handout.removed') setTick((n) => n + 1);
    });
    return () => void Promise.resolve(unlisten).then((off) => off?.());
  }, []);
  return gone;
}

/**
 * The handout a whisper carries (the welcome): its title and the start of the note, and a click opens it. Once the
 * handout is deleted it still says what it was, plainly "no longer available", and opens nothing.
 */
export function WhisperHandoutCard({ card }: { card: WhisperCard }) {
  const gone = useHandoutGone(card.handoutId);
  const icon =
    card.kind === 'pdf' ? <Paperclip size={14} aria-hidden /> : <FileText size={14} aria-hidden />;
  const preview = card.excerpt ? plainPreview(card.excerpt) : '';
  const body = (
    <span className="vtt-card-body">
      <span className="vtt-card-title">
        {icon}
        <b>{card.title}</b>
      </span>
      {gone ? (
        <span className="vtt-card-excerpt vtt-muted">This handout is no longer available.</span>
      ) : (
        preview && <span className="vtt-card-excerpt">{preview}</span>
      )}
    </span>
  );
  return gone ? (
    <span className="vtt-card vtt-card-handout vtt-whisper-card vtt-whisper-card-gone">{body}</span>
  ) : (
    <button
      type="button"
      className="vtt-card vtt-card-handout vtt-whisper-card"
      aria-label={`Open the handout: ${card.title}`}
      onClick={() => showHandout(card.handoutId)}
    >
      {body}
    </button>
  );
}
