import type { GlossaryKind } from '@vtt-chat-app/shared';

export interface MapNode {
  id: string;
  name: string;
  aliases: string[];
  kind: GlossaryKind;
  gist: string;
  dmOnly: boolean;
  /** Session numbers it was first and last heard in; null for an entry the DM typed and nobody has said. */
  first: number | null;
  last: number | null;
  timesSeen: number;
  radius: number;
}

export interface MapLink {
  id: string;
  a: string;
  b: string;
  fact: string;
}

export interface MapGraph {
  nodes: MapNode[];
  links: MapLink[];
  /** The newest session any entry was heard in, at least 1. */
  sessions: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Screen = world * scale + (x, y). */
export interface View {
  x: number;
  y: number;
  scale: number;
}
