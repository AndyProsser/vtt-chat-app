import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationNodeDatum,
} from 'd3-force';

import type { MapLink, MapNode, Point } from '../types/map.js';

interface Placed extends SimulationNodeDatum {
  id: string;
  radius: number;
}

export interface MapLayout {
  set(nodes: MapNode[], links: MapLink[]): void;
  /** Runs up to `ticks` steps; true once nothing is left to move. */
  step(ticks: number): boolean;
  positions(): ReadonlyMap<string, Point>;
}

const LINK_DISTANCE = 90;
const BESIDE = 40;

/**
 * A force layout ticked by the caller, so nothing runs unless a frame is being drawn. Places are remembered, so an
 * entry hidden by a filter or the timeline comes back where it was.
 */
export function createMapLayout(): MapLayout {
  const remembered = new Map<string, Point>();
  const simulation = forceSimulation<Placed>().stop();
  let current: Placed[] = [];
  let shape = '';

  const remember = () => {
    for (const n of current) remembered.set(n.id, { x: n.x!, y: n.y! });
  };

  return {
    set(nodes, links) {
      const next = JSON.stringify([nodes.map((n) => n.id), links.map((l) => l.id)]);
      if (next === shape) return;
      shape = next;
      remember();
      current = nodes.map((n, i) => {
        const at = remembered.get(n.id) ?? beside(n.id, links, remembered, i);
        return { id: n.id, radius: n.radius, ...at };
      });
      simulation
        .nodes(current)
        .force(
          'link',
          forceLink<Placed, { source: string; target: string }>(
            links.map((l) => ({ source: l.a, target: l.b })),
          )
            .id((n) => n.id)
            .distance(LINK_DISTANCE),
        )
        .force('charge', forceManyBody().strength(-220))
        .force(
          'collide',
          forceCollide<Placed>((n) => n.radius + 14),
        )
        .force('x', forceX(0).strength(0.06))
        .force('y', forceY(0).strength(0.06))
        .alpha(remembered.size === 0 ? 1 : 0.5);
    },
    step(ticks) {
      const settled = () => current.length === 0 || simulation.alpha() < simulation.alphaMin();
      for (let i = 0; i < ticks && !settled(); i++) simulation.tick();
      return settled();
    },
    positions: () => new Map(current.map((n) => [n.id, { x: n.x!, y: n.y! }])),
  };
}

/** Where a new entry starts: next to something it is linked to, else left for d3 to spread out. */
function beside(
  id: string,
  links: MapLink[],
  placed: ReadonlyMap<string, Point>,
  turn: number,
): Partial<Point> {
  for (const l of links) {
    const other = l.a === id ? l.b : l.b === id ? l.a : undefined;
    const at = other === undefined ? undefined : placed.get(other);
    if (at) return { x: at.x + BESIDE * Math.cos(turn), y: at.y + BESIDE * Math.sin(turn) };
  }
  return {};
}
