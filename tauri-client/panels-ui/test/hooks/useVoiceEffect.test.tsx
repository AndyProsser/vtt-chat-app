// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

const posted = vi.hoisted(() => [] as unknown[]);
const listeners = vi.hoisted(() => [] as ((v: string) => void)[]);
vi.mock('../../src/lib/tauriBridge.js', () => ({
  accountErrorMessage: (e: unknown) => String(e),
  campaignApi: vi.fn(async (_m: string, _p: string, body: unknown) => void posted.push(body)),
  voiceEffectGet: vi.fn(async () => 'normal'),
  voiceEffectSet: vi.fn(async () => undefined),
  onVoiceEffect: vi.fn(async (handler: (v: string) => void) => {
    listeners.push(handler);
    return () => void listeners.splice(listeners.indexOf(handler), 1);
  }),
}));

import { useVoiceEffect } from '../../src/hooks/useVoiceEffect.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('tells the server once about a voice change, however many parts of the window are watching', async () => {
  const Watcher = () => (useVoiceEffect(), null);
  const root = createRoot(document.createElement('div'));
  await act(async () => {
    root.render(
      <>
        <Watcher />
        <Watcher />
      </>,
    );
  });
  const say = (v: string) => act(async () => listeners.forEach((l) => l(v)));
  await say('giant');
  expect(posted).toEqual([{ voice: 'giant' }]);
  await say('normal');
  expect(posted).toEqual([{ voice: 'giant' }, { voice: 'normal' }]);
  await act(async () => root.unmount());
});
