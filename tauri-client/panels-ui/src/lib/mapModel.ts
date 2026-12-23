import type { GlossaryEntry, GlossaryKind } from '@vtt-chat-app/shared';

import { MAX_RADIUS, MIN_RADIUS } from '../consts/map.js';
import type { MapGraph, MapLink, MapNode } from '../types/map.js';

const radiusFor = (heard: number) => Math.min(MAX_RADIUS, MIN_RADIUS + 2 * Math.sqrt(heard));

/** The campaign's approved entries and the relations between them, as the glossary route serves them. */
export function buildGraph(entries: GlossaryEntry[]): MapGraph {
  const nodes: MapNode[] = entries
    .filter((e) => e.status === 'approved')
    .map((e) => ({
      id: e.id,
      name: e.term,
      aliases: e.aliases,
      kind: e.kind,
      gist: e.gist,
      dmOnly: e.visibility === 'dm',
      first: e.firstSeen?.number ?? null,
      last: e.lastSeen?.number ?? null,
      timesSeen: e.timesSeen,
      radius: radiusFor(e.timesSeen + e.timesRecalled),
    }));
  const known = new Set(nodes.map((n) => n.id));
  // A relation is served on both of its ends; its id makes it one line.
  const links = new Map<string, MapLink>();
  for (const e of entries) {
    for (const r of e.relations) {
      if (links.has(r.id) || !known.has(e.id) || !known.has(r.otherId)) continue;
      links.set(r.id, { id: r.id, a: e.id, b: r.otherId, fact: r.fact });
    }
  }
  const sessions = nodes.reduce((max, n) => Math.max(max, n.first ?? 0, n.last ?? 0), 1);
  return { nodes, links: [...links.values()], sessions };
}

/** What the campaign knew at `session`, without the hidden kinds. */
export function visibleGraph(
  graph: MapGraph,
  session: number,
  hidden: ReadonlySet<GlossaryKind>,
): MapGraph {
  const nodes = graph.nodes.filter(
    (n) => !hidden.has(n.kind) && (n.first === null || n.first <= session),
  );
  const shown = new Set(nodes.map((n) => n.id));
  const links = graph.links.filter((l) => shown.has(l.a) && shown.has(l.b));
  return { nodes, links, sessions: graph.sessions };
}

/** An entry and everything one step from it. */
export function neighbourhood(links: MapLink[], id: string): Set<string> {
  const near = new Set([id]);
  for (const l of links) {
    if (l.a === id) near.add(l.b);
    if (l.b === id) near.add(l.a);
  }
  return near;
}

export function findNodes(nodes: MapNode[], query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return nodes
    .filter((n) => [n.name, ...n.aliases].some((name) => name.toLowerCase().includes(q)))
    .map((n) => n.id);
}
