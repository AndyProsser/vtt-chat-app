/** A canvas context that records the text it was asked to write and the dashed strokes. */
export function fakeContext() {
  const state = { dash: [] as number[], saved: [] as number[] };
  const ctx = {
    texts: [] as { text: string; alpha: number }[],
    dashed: 0,
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'center',
    lineJoin: 'round',
    save: () => undefined,
    restore: () => undefined,
    setTransform: () => undefined,
    translate: () => undefined,
    scale: () => undefined,
    clearRect: () => undefined,
    beginPath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    arc: () => undefined,
    fill: () => undefined,
    stroke: () => {
      if (state.dash.length > 0) ctx.dashed += 1;
    },
    setLineDash: (dash: number[]) => {
      state.dash = dash;
    },
    strokeText: () => undefined,
    fillText: (text: string) => ctx.texts.push({ text, alpha: ctx.globalAlpha }),
  };
  return ctx;
}
