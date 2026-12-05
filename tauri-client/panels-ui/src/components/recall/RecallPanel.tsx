import { SegmentedControl, TextField } from '@radix-ui/themes';
import type { RecallContext } from '@vtt-chat-app/shared';
import { Search } from 'lucide-react';
import { useState } from 'react';

import { useRecall, type RecallWhen } from '../../hooks/useRecall.js';
import { useRecallState } from '../../hooks/useRecallState.js';
import { recallMark, recallPassage } from '../../lib/tauriBridge.js';
import { RecallEntryCard } from './RecallEntryCard.js';
import { RecallPassageRow } from './RecallPassageRow.js';

/**
 * Recall (0.8.0): the DM describes what they remember ("the trader with the cart") and sees the matching people,
 * places and things, then the moments themselves, quoted with where they came from. Search only, DM only.
 */
export function RecallPanel() {
  const state = useRecallState();
  const [query, setQuery] = useState('');
  const [when, setWhen] = useState<RecallWhen>('all');
  const { result, error } = useRecall(query, when);
  const [open, setOpen] = useState<string | null>(null);
  const [context, setContext] = useState<RecallContext | null>(null);
  const [marked] = useState(() => new Set<string>());

  const toggle = (passageId: string) => {
    if (open === passageId) {
      setOpen(null);
      return;
    }
    setOpen(passageId);
    setContext(null);
    void recallPassage(passageId).then(setContext, () => setContext(null));
    // Opening a result is what makes it memory (the next session folds it in). Once per result per panel.
    if (!marked.has(passageId)) {
      marked.add(passageId);
      void recallMark({ passageId }).catch(() => marked.delete(passageId));
    }
  };

  return (
    <div className="vtt-recall">
      <h2 className="vtt-head vtt-panel-title">Recall</h2>
      {state === 'learning' && (
        <span className="vtt-muted">
          Still learning this campaign: results are by words only for now.
        </span>
      )}
      {state === 'off' && <span className="vtt-muted">Recall is switched off on this server.</span>}
      <div className="vtt-form-row">
        <Search size={14} aria-hidden />
        <TextField.Root
          size="2"
          type="search"
          autoFocus
          style={{ flex: 1, minWidth: 140 }}
          aria-label="Describe what you remember"
          placeholder="the trader with the cart…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <SegmentedControl.Root size="1" value={when} onValueChange={(v) => setWhen(v as RecallWhen)}>
        <SegmentedControl.Item value="all">All</SegmentedControl.Item>
        <SegmentedControl.Item value="last3">Last 3</SegmentedControl.Item>
        <SegmentedControl.Item value="last10">Last 10</SegmentedControl.Item>
      </SegmentedControl.Root>
      {error && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {error}
        </div>
      )}
      {result && result.entries.length === 0 && result.passages.length === 0 && (
        <span className="vtt-muted">Nothing found. Try other words.</span>
      )}
      {result?.entries.map((e) => (
        <RecallEntryCard key={e.id} entry={e} />
      ))}
      {result?.passages.map((p) => (
        <RecallPassageRow
          key={p.id}
          passage={p}
          open={open === p.id}
          context={open === p.id ? context : null}
          onToggle={() => toggle(p.id)}
        />
      ))}
    </div>
  );
}
