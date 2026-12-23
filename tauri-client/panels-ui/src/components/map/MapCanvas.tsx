import { useEffect, useRef } from 'react';

import { createMapLayout, type MapLayout } from '../../lib/mapLayout.js';
import { drawMap, type MapColours } from '../../lib/mapDraw.js';
import { fitView, hitTest, toWorld, zoomAt } from '../../lib/mapView.js';
import { isPageVisible, watchPageVisibility } from '../../lib/pageVisibility.js';
import { useThemeStore } from '../../lib/themeStore.js';
import type { MapGraph, View } from '../../types/map.js';

/** Layout steps per drawn frame: a map settles in a couple of seconds. */
const TICKS_PER_FRAME = 3;
/** A press that moves further than this is a drag, not a click. */
const DRAG_PX = 3;
const WHEEL_ZOOM = 1.15;

function colours(el: Element): MapColours {
  const style = getComputedStyle(el);
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    text: read('--vtt-ink', '#222'),
    muted: read('--vtt-muted', '#777'),
    line: read('--vtt-edge', '#bbb'),
    surface: read('--vtt-bg', '#fff'),
  };
}

/**
 * The drawn map. Frames are asked for only while the layout is still moving or something changed, and never while the
 * window is hidden.
 */
export function MapCanvas({
  graph,
  focus,
  found,
  onPick,
}: {
  graph: MapGraph;
  focus: string | undefined;
  found: string[];
  onPick: (id: string | undefined) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const layout = useRef<MapLayout>(null);
  layout.current ??= createMapLayout();
  const view = useRef<View>({ x: 0, y: 0, scale: 1 });
  /** Until the DM pans or zooms, the view keeps the whole map in sight. */
  const moved = useRef(false);
  const frame = useRef(0);
  const scene = useRef({ graph, focus, found });
  scene.current = { graph, focus, found };
  const themeId = useThemeStore((s) => s.themeId);

  const redraw = useRef(() => {});
  redraw.current = () => {
    if (frame.current || !isPageVisible()) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const el = canvas.current;
      const ctx = el?.getContext('2d');
      if (!el || !ctx) return;
      const settled = layout.current!.step(TICKS_PER_FRAME);
      const positions = layout.current!.positions();
      const { clientWidth: width, clientHeight: height } = el;
      const ratio = window.devicePixelRatio || 1;
      // Setting a canvas's size clears it and resets its context, so only when it changed.
      if (el.width !== Math.round(width * ratio)) el.width = Math.round(width * ratio);
      if (el.height !== Math.round(height * ratio)) el.height = Math.round(height * ratio);
      if (!moved.current) view.current = fitView([...positions.values()], width, height);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawMap(ctx, {
        ...scene.current,
        positions,
        view: view.current,
        width,
        height,
        colours: colours(el),
      });
      if (!settled) redraw.current();
    });
  };

  useEffect(() => {
    layout.current!.set(graph.nodes, graph.links);
    redraw.current();
  }, [graph]);

  // Something focused from Find may be off screen: bring it to the middle.
  useEffect(() => {
    const el = canvas.current;
    const at = focus ? layout.current!.positions().get(focus) : undefined;
    if (el && at && moved.current) {
      const x = at.x * view.current.scale + view.current.x;
      const y = at.y * view.current.scale + view.current.y;
      if (x < 0 || y < 0 || x > el.clientWidth || y > el.clientHeight) {
        view.current = {
          ...view.current,
          x: el.clientWidth / 2 - at.x * view.current.scale,
          y: el.clientHeight / 2 - at.y * view.current.scale,
        };
      }
    }
    redraw.current();
  }, [focus, found, themeId]);

  useEffect(() => {
    const el = canvas.current!;
    const draw = () => redraw.current();
    const stop = () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
    const unwatch = watchPageVisibility(document, (visible) => (visible ? draw() : stop()));
    const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(draw);
    resize?.observe(el);
    const scheme = window.matchMedia?.('(prefers-color-scheme: dark)');
    scheme?.addEventListener('change', draw);
    // Added by hand: React's wheel listener cannot stop the page from scrolling.
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      moved.current = true;
      const factor = e.deltaY < 0 ? WHEEL_ZOOM : 1 / WHEEL_ZOOM;
      view.current = zoomAt(view.current, e.offsetX, e.offsetY, factor);
      draw();
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      stop();
      unwatch();
      resize?.disconnect();
      scheme?.removeEventListener('change', draw);
      el.removeEventListener('wheel', wheel);
    };
  }, []);

  const press = useRef<{ x: number; y: number; from: View; dragged: boolean }>(null);

  return (
    <canvas
      ref={canvas}
      className="vtt-map-canvas"
      role="img"
      aria-label="Map of the campaign's memory"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        press.current = { x: e.clientX, y: e.clientY, from: view.current, dragged: false };
      }}
      onPointerMove={(e) => {
        const p = press.current;
        if (!p) return;
        const [dx, dy] = [e.clientX - p.x, e.clientY - p.y];
        if (!p.dragged && Math.hypot(dx, dy) <= DRAG_PX) return;
        p.dragged = true;
        moved.current = true;
        view.current = { ...p.from, x: p.from.x + dx, y: p.from.y + dy };
        redraw.current();
      }}
      onPointerUp={(e) => {
        const p = press.current;
        press.current = null;
        if (!p || p.dragged) return;
        const at = toWorld(view.current, e.nativeEvent.offsetX, e.nativeEvent.offsetY);
        onPick(hitTest(scene.current.graph.nodes, layout.current!.positions(), at.x, at.y));
      }}
      onPointerCancel={() => {
        press.current = null;
      }}
    />
  );
}
