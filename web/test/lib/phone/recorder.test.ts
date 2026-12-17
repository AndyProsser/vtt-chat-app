import { describe, expect, it, vi } from 'vitest';

import { startRecording } from '../../../src/lib/phone/recorder.js';

class FakeRecorder extends EventTarget {
  state: 'inactive' | 'recording' | 'paused' = 'inactive';
  mimeType = 'audio/webm;codecs=opus';
  start() {
    this.state = 'recording';
  }
  pause() {
    this.state = 'paused';
  }
  resume() {
    this.state = 'recording';
  }
  stop() {
    this.state = 'inactive';
    queueMicrotask(() => {
      this.dispatchEvent(Object.assign(new Event('dataavailable'), { data: new Blob(['abc']) }));
      this.dispatchEvent(new Event('stop'));
    });
  }
}

function setup() {
  const track = { stop: vi.fn() };
  const media = { getTracks: () => [track] } as unknown as MediaStream;
  const recorder = new FakeRecorder();
  let now = 1000;
  const deps = {
    getStream: async () => media,
    make: () => recorder as unknown as MediaRecorder,
    now: () => now,
  };
  return { track, recorder, deps, tick: (ms: number) => void (now += ms) };
}

describe('a recording', () => {
  it('hands back what was said when stopped, and lets go of the microphone', async () => {
    const t = setup();
    const r = await startRecording(t.deps);
    const got = await r.stop();
    expect(await got?.text()).toBe('abc');
    expect(got?.type).toBe('audio/webm;codecs=opus');
    expect(t.track.stop).toHaveBeenCalled();
  });

  it('counts only the time it was not paused', async () => {
    const t = setup();
    const r = await startRecording(t.deps);
    t.tick(3000);
    r.pause();
    t.tick(10_000);
    expect(r.elapsedMs()).toBe(3000);
    r.resume();
    t.tick(2000);
    expect(r.elapsedMs()).toBe(5000);
  });

  it('hands back nothing when discarded, and lets go of the microphone', async () => {
    const t = setup();
    const r = await startRecording(t.deps);
    r.discard();
    expect(await r.stop()).toBeUndefined();
    expect(t.track.stop).toHaveBeenCalled();
  });

  it('gives the same recording to a second stop (a tap as the phone locks)', async () => {
    const t = setup();
    const r = await startRecording(t.deps);
    const [a, b] = await Promise.all([r.stop(), r.stop()]);
    expect(a).toBe(b);
  });

  it('lets go of the microphone if the recorder cannot be made', async () => {
    const t = setup();
    await expect(
      startRecording({
        ...t.deps,
        make: () => {
          throw new Error('unsupported');
        },
      }),
    ).rejects.toThrow('unsupported');
    expect(t.track.stop).toHaveBeenCalled();
  });
});
