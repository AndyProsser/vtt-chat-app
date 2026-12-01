import type { SceneDraft } from './sceneDraft.js';

type Layer = SceneDraft['layers'][number];

/** What the preview needs from the outside, so it can be tested with a fake clock and a fake speaker. */
export interface PreviewDeps {
  play: (playId: string, takeId: string, looping: boolean, volume: number) => Promise<unknown>;
  stopAll: () => Promise<unknown>;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  random: () => number;
}

/** A random layer's wait before its next sound: somewhere from its shortest to its longest gap, in ms. */
export function nextGapMs(min: number | null, max: number | null, random: number): number {
  const lo = Math.max(1, min ?? 8);
  const hi = Math.max(lo, max ?? 20);
  return Math.round((lo + random * (hi - lo)) * 1000);
}

/**
 * Plays a scene as drafted, on this computer only: loops start together and run until stopped; a random layer
 * drops one of its sound's takes in after a random gap, again and again. `takesOf` gives a sound's take ids.
 * Nothing is sent anywhere: the Rust side only mixes it into the local speakers.
 */
export function createScenePreview(
  layers: readonly Layer[],
  takesOf: (soundId: string) => string[],
  deps: PreviewDeps,
) {
  let running = false;
  let run = 0;
  const timers = new Set<unknown>();

  const pick = (soundId: string): string | undefined => {
    const takes = takesOf(soundId);
    return takes[Math.floor(deps.random() * takes.length)];
  };

  function schedule(layer: Layer, index: number, count: number, thisRun: number) {
    const handle = deps.setTimer(
      () => {
        timers.delete(handle);
        if (!running || thisRun !== run) return;
        const take = pick(layer.soundId);
        if (take)
          void deps
            .play(`preview-${thisRun}-${index}-${count}`, take, false, layer.volume)
            .catch(() => undefined);
        schedule(layer, index, count + 1, thisRun);
      },
      nextGapMs(layer.minIntervalSec, layer.maxIntervalSec, deps.random()),
    );
    timers.add(handle);
  }

  return {
    get running() {
      return running;
    },
    start() {
      this.stop();
      running = true;
      run += 1;
      layers.forEach((layer, index) => {
        if (layer.mode === 'loop') {
          const take = pick(layer.soundId);
          if (take)
            void deps
              .play(`preview-${run}-${index}-loop`, take, true, layer.volume)
              .catch(() => undefined);
        } else {
          schedule(layer, index, 0, run);
        }
      });
    },
    stop() {
      running = false;
      timers.forEach((t) => deps.clearTimer(t));
      timers.clear();
      void deps.stopAll().catch(() => undefined);
    },
  };
}
