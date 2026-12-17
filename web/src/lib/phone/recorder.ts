/** One recording from the microphone, in whatever format the browser records. No React, so it can be tested. */
import { pickMimeType } from './lore.js';

export interface RecorderDeps {
  getStream: () => Promise<MediaStream>;
  make: (stream: MediaStream) => MediaRecorder;
  now: () => number;
}

export interface Recording {
  pause(): void;
  resume(): void;
  elapsedMs(): number;
  /** Ends it and lets go of the microphone. The audio, or nothing if it was discarded or empty. Safe to call twice. */
  stop(): Promise<Blob | undefined>;
  discard(): void;
}

export const browserRecorder: RecorderDeps = {
  getStream: () => {
    if (!navigator.mediaDevices?.getUserMedia)
      return Promise.reject(new Error('this browser only records over HTTPS'));
    return navigator.mediaDevices.getUserMedia({ audio: true });
  },
  make: (stream) => {
    const mimeType = pickMimeType((t) => MediaRecorder.isTypeSupported(t));
    // Speech: plenty for Whisper, and about a third of a megabyte a minute.
    return new MediaRecorder(stream, {
      audioBitsPerSecond: 48_000,
      ...(mimeType ? { mimeType } : {}),
    });
  },
  now: () => Date.now(),
};

export async function startRecording(deps: RecorderDeps = browserRecorder): Promise<Recording> {
  const stream = await deps.getStream();
  const release = () => stream.getTracks().forEach((t) => t.stop());
  let recorder: MediaRecorder;
  const chunks: Blob[] = [];
  try {
    recorder = deps.make(stream);
    recorder.addEventListener('dataavailable', (e) => {
      const { data } = e as BlobEvent;
      if (data.size > 0) chunks.push(data);
    });
    recorder.start(1000);
  } catch (error) {
    release();
    throw error;
  }

  let banked = 0;
  let since: number | null = deps.now();
  let discarded = false;
  let ended: Promise<Blob | undefined> | undefined;

  const stop = (): Promise<Blob | undefined> =>
    (ended ??= new Promise<Blob | undefined>((resolve) => {
      const finish = () => {
        release();
        resolve(
          discarded || chunks.length === 0
            ? undefined
            : new Blob(chunks, { type: recorder.mimeType }),
        );
      };
      if (recorder.state === 'inactive') return finish();
      recorder.addEventListener('stop', finish, { once: true });
      recorder.stop();
    }));

  return {
    pause() {
      if (recorder.state !== 'recording') return;
      recorder.pause();
      if (since !== null) banked += deps.now() - since;
      since = null;
    },
    resume() {
      if (recorder.state !== 'paused') return;
      recorder.resume();
      since = deps.now();
    },
    elapsedMs: () => banked + (since === null ? 0 : deps.now() - since),
    stop,
    discard() {
      discarded = true;
      void stop();
    },
  };
}
