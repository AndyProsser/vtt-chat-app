import { TextField } from '@radix-ui/themes';
import {
  GLOSSARY_KIND_LABELS,
  GLOSSARY_KINDS,
  type GlossaryEntry,
  type GlossaryKind,
} from '@vtt-chat-app/shared';
import { useEffect, useMemo, useState } from 'react';

import { KIND_COLOURS } from '../../consts/map.js';
import { useCampaignQuery } from '../../hooks/useCampaignQuery.js';
import { useMapPlay } from '../../hooks/useMapPlay.js';
import { buildGraph, findNodes, visibleGraph } from '../../lib/mapModel.js';
import { MapCanvas } from './MapCanvas.js';
import { MapCard } from './MapCard.js';
import { MapTimeline } from './MapTimeline.js';

const NOTHING: string[] = [];

/** The campaign's memory as a map: who is connected to whom, and how that grew. DM only, read-only. */
export function MapPanel() {
  const glossary = useCampaignQuery<{ terms: GlossaryEntry[] }>('gm/glossary', []);
  const { reload } = glossary;
  // No event says the glossary changed, so it is read again when the DM comes back to the window.
  useEffect(() => {
    window.addEventListener('focus', reload);
    return () => window.removeEventListener('focus', reload);
  }, [reload]);

  const graph = useMemo(() => buildGraph(glossary.data?.terms ?? []), [glossary.data]);
  const play = useMapPlay(graph.sessions);
  const [hidden, setHidden] = useState<ReadonlySet<GlossaryKind>>(new Set());
  const [search, setSearch] = useState('');
  const [focus, setFocus] = useState<string>();
  const shown = useMemo(
    () => visibleGraph(graph, play.session, hidden),
    [graph, play.session, hidden],
  );
  const matches = useMemo(() => findNodes(shown.nodes, search), [shown, search]);
  const focused = shown.nodes.find((n) => n.id === focus);
  // Filtered out, not yet met, or deleted: it is no longer focused when it comes back.
  useEffect(() => {
    if (focus && !focused) setFocus(undefined);
  }, [focus, focused]);

  const kinds = GLOSSARY_KINDS.filter((k) => graph.nodes.some((n) => n.kind === k));
  const toggleKind = (kind: GlossaryKind) => {
    const next = new Set(hidden);
    if (!next.delete(kind)) next.add(kind);
    setHidden(next);
  };

  return (
    <div className="vtt-map">
      <div className="vtt-map-head">
        <h2 className="vtt-head vtt-panel-title">Memory map</h2>
        <TextField.Root
          size="1"
          aria-label="Find a name"
          placeholder="Find a name"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setFocus(undefined);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') setFocus(matches[0]);
          }}
        />
      </div>
      {glossary.error && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {glossary.error}
        </div>
      )}
      {!glossary.data && !glossary.error && <span className="vtt-muted">Loading…</span>}
      {glossary.data && graph.nodes.length === 0 && (
        <span className="vtt-muted">
          Nothing to map yet. Entries appear here as your glossary grows.
        </span>
      )}
      {graph.nodes.length > 0 && (
        <>
          <div className="vtt-map-kinds">
            {kinds.map((k) => (
              <button
                key={k}
                type="button"
                className="vtt-map-kind"
                aria-pressed={!hidden.has(k)}
                onClick={() => toggleKind(k)}
              >
                <svg width="9" height="9" aria-hidden="true">
                  <circle cx="4.5" cy="4.5" r="4.5" fill={KIND_COLOURS[k]} />
                </svg>
                {GLOSSARY_KIND_LABELS[k]}
              </button>
            ))}
          </div>
          <div className="vtt-map-body">
            <MapCanvas
              graph={shown}
              focus={focused?.id}
              found={focused ? NOTHING : matches}
              onPick={(id) => {
                setSearch('');
                setFocus(id === focus ? undefined : id);
              }}
            />
            {focused && <MapCard node={focused} links={shown.links} />}
          </div>
          {graph.sessions > 1 && (
            <MapTimeline
              session={play.session}
              sessions={graph.sessions}
              playing={play.playing}
              onSession={play.setSession}
              onToggle={play.toggle}
            />
          )}
        </>
      )}
    </div>
  );
}
