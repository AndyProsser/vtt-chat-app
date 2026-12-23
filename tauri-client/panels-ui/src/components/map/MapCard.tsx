import { Button } from '@radix-ui/themes';
import { GLOSSARY_KIND_LABELS } from '@vtt-chat-app/shared';

import { useRecallState } from '../../hooks/useRecallState.js';
import { requestRecallQuery } from '../../lib/recallRequest.js';
import { panelOpen } from '../../lib/tauriBridge.js';
import type { MapLink, MapNode } from '../../types/map.js';

/** What is known of the focused entry. */
export function MapCard({ node, links }: { node: MapNode; links: MapLink[] }) {
  const recall = useRecallState();
  const facts = links.filter((l) => l.a === node.id || l.b === node.id);
  const heard =
    node.first === null
      ? 'Not heard in a session yet'
      : `First heard in session ${node.first} · heard ${node.timesSeen} times`;
  return (
    <aside className="vtt-map-card" aria-label="Entry">
      <b>{node.name}</b>
      <span className="vtt-muted">
        {GLOSSARY_KIND_LABELS[node.kind]}
        {node.dmOnly ? ' · only you' : ''}
      </span>
      <span className="vtt-muted">{heard}</span>
      {node.gist && <p>{node.gist}</p>}
      {facts.length > 0 && (
        <ul>
          {facts.map((l) => (
            <li key={l.id}>{l.fact}</li>
          ))}
        </ul>
      )}
      {(recall === 'ready' || recall === 'learning') && (
        <Button
          size="1"
          variant="soft"
          onClick={() => {
            requestRecallQuery(node.name);
            void panelOpen('recall').catch(console.error);
          }}
        >
          Open in Recall
        </Button>
      )}
    </aside>
  );
}
