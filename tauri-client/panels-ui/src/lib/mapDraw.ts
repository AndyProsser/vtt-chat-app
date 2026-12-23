import { KIND_COLOURS, LABEL_SCALE } from '../consts/map.js';
import type { MapGraph, Point, View } from '../types/map.js';
import { neighbourhood } from './mapModel.js';

export interface MapColours {
  text: string;
  muted: string;
  line: string;
  surface: string;
}

export interface MapScene {
  graph: MapGraph;
  positions: ReadonlyMap<string, Point>;
  view: View;
  /** The drawing area, in CSS pixels. */
  width: number;
  height: number;
  focus?: string;
  found: string[];
  colours: MapColours;
}

const FADED = 0.2;

/** Draws the whole map. The caller has already scaled the context for the screen's pixel ratio. */
export function drawMap(ctx: CanvasRenderingContext2D, scene: MapScene): void {
  const { graph, positions, view, focus, found, colours } = scene;
  const near = focus ? neighbourhood(graph.links, focus) : undefined;
  // What is being looked for wins over what is focused; with neither, everything is bright.
  const lit = found.length > 0 ? new Set(found) : near;
  const bright = (id: string) => !lit || lit.has(id);
  // Sizes that should not change with the zoom are divided by it.
  const px = (n: number) => n / view.scale;

  const write = (text: string, x: number, y: number, colour: string) => {
    ctx.lineWidth = px(3);
    ctx.strokeStyle = colours.surface;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = colour;
    ctx.fillText(text, x, y);
  };

  ctx.clearRect(0, 0, scene.width, scene.height);
  ctx.save();
  ctx.translate(view.x, view.y);
  ctx.scale(view.scale, view.scale);
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);

  const focused = graph.links.filter((l) => found.length === 0 && (l.a === focus || l.b === focus));
  for (const link of graph.links) {
    const a = positions.get(link.a);
    const b = positions.get(link.b);
    if (!a || !b) continue;
    const own = focused.includes(link);
    ctx.globalAlpha = lit && !own ? FADED : 1;
    ctx.strokeStyle = own ? colours.muted : colours.line;
    ctx.lineWidth = px(own ? 1.5 : 1);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  for (const node of graph.nodes) {
    const at = positions.get(node.id);
    if (!at) continue;
    ctx.globalAlpha = bright(node.id) ? 1 : FADED;
    ctx.fillStyle = KIND_COLOURS[node.kind];
    ctx.beginPath();
    ctx.arc(at.x, at.y, node.radius, 0, Math.PI * 2);
    ctx.fill();
    if (node.id === focus) {
      ctx.strokeStyle = colours.text;
      ctx.lineWidth = px(2);
      ctx.stroke();
    }
    if (node.dmOnly) {
      ctx.setLineDash([px(3), px(3)]);
      ctx.strokeStyle = colours.muted;
      ctx.lineWidth = px(1);
      ctx.beginPath();
      ctx.arc(at.x, at.y, node.radius + 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  ctx.font = `${px(12)}px sans-serif`;
  for (const node of graph.nodes) {
    const at = positions.get(node.id);
    if (!at || (view.scale < LABEL_SCALE && !lit?.has(node.id))) continue;
    ctx.globalAlpha = bright(node.id) ? 1 : FADED;
    write(node.name, at.x, at.y + node.radius + px(16), colours.text);
  }

  ctx.globalAlpha = 1;
  ctx.font = `${px(11)}px sans-serif`;
  for (const link of focused) {
    const a = positions.get(link.a);
    const b = positions.get(link.b);
    if (a && b) write(link.fact, (a.x + b.x) / 2, (a.y + b.y) / 2, colours.muted);
  }
  ctx.restore();
}
