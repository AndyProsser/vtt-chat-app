import { GLOSSARY_KIND_LABELS, type RecallEntry } from '@vtt-chat-app/shared';

/** A memory card: who or what it is, in a line, and the sessions it was seen in. */
export function RecallEntryCard({ entry }: { entry: RecallEntry }) {
  return (
    <div className="vtt-recall-card">
      <div className="vtt-recall-card-head">
        <b>{entry.name}</b>
        <span className="vtt-muted">{GLOSSARY_KIND_LABELS[entry.kind] ?? entry.kind}</span>
      </div>
      {entry.gist && <span>{entry.gist}</span>}
      {entry.sessions.length > 0 && (
        <span className="vtt-muted">Sessions {entry.sessions.map((s) => s.number).join(', ')}</span>
      )}
    </div>
  );
}
