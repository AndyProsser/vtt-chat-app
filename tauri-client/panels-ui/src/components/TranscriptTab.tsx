import { useEffect, useRef, useState } from 'react';

import {
  clock,
  speakerName,
  transcriptRows,
  type SceneMarker,
  type TranscriptRow,
  type Utterance,
} from '../lib/history.js';
import { accountErrorMessage, campaignApi } from '../lib/tauriBridge.js';
import { rowAt, takeView, watchView } from '../lib/viewRequest.js';

/** The raw transcript, loaded when its tab is opened (the DM's, and only with "Include dev builds" on). */
export function TranscriptTab({ id }: { id: string }) {
  const [rows, setRows] = useState<TranscriptRow[]>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let cancelled = false;
    campaignApi<{ utterances: Utterance[]; markers?: SceneMarker[] }>(
      'GET',
      `recordings/${id}/transcript`,
    ).then(
      (d) => !cancelled && setRows(transcriptRows(d.utterances, d.markers)),
      (e: unknown) => !cancelled && setError(accountErrorMessage(e)),
    );
    return () => {
      cancelled = true;
    };
  }, [id]);
  // Recall opens the transcript at a time: scroll to the line there, once the rows are in and for a later request.
  const [at, setAt] = useState<number>();
  const mark = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const ask = () => {
      const t = Number(takeView('transcript', id));
      if (Number.isFinite(t)) setAt(t);
    };
    ask();
    return watchView('transcript', id, ask);
  }, [id]);
  useEffect(() => {
    if (at !== undefined && rows) mark.current?.scrollIntoView({ block: 'center' });
  }, [at, rows]);
  const startOf = (r: TranscriptRow) => (r.kind === 'scene' ? r.atMs : r.line.startMs);
  const shown = rows && at !== undefined ? rowAt(rows.map(startOf), at) : -1;
  if (error) {
    return (
      <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
        {error}
      </div>
    );
  }
  if (!rows) return <span className="vtt-muted">Loading the transcript…</span>;
  return (
    <div className="vtt-transcript">
      {rows.length === 0 && <span className="vtt-muted">No transcript yet.</span>}
      {rows.map((row, i) =>
        row.kind === 'scene' ? (
          <p
            key={i}
            ref={i === shown ? mark : undefined}
            className={`vtt-muted${i === shown ? ' vtt-transcript-at' : ''}`}
            style={{ borderBlockStart: '1px solid currentColor' }}
          >
            {clock(row.atMs)} · <b>Scene: {row.name}</b>
          </p>
        ) : (
          <p
            key={i}
            ref={i === shown ? mark : undefined}
            {...(i === shown ? { className: 'vtt-transcript-at' } : {})}
          >
            <span className="vtt-muted">{clock(row.line.startMs)}</span>{' '}
            <b>{speakerName(row.line.speaker)}</b>
            {row.line.typed ? <span className="vtt-muted"> (typed)</span> : null} {row.line.text}
          </p>
        ),
      )}
    </div>
  );
}
