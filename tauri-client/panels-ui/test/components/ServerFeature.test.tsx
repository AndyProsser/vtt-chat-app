import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const features = vi.hoisted(() => ({ value: { ai: true, recording: true } }));
vi.mock('../../src/hooks/useServerFeatures.js', () => ({
  useServerFeatures: () => features.value,
}));

import { ServerFeature } from '../../src/components/ServerFeature.js';

let root: Root;
let host: HTMLElement;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  host = document.createElement('div');
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
});

const draw = (need: 'ai' | 'recording') =>
  act(async () =>
    root.render(
      <ServerFeature need={need}>
        <button>Record</button>
      </ServerFeature>,
    ),
  );

describe('ServerFeature', () => {
  it('shows what a server runs', async () => {
    features.value = { ai: true, recording: true };
    await draw('recording');
    expect(host.querySelector('button')).not.toBeNull();
  });

  it('draws nothing at all when the server does not run it: no disabled button, no text', async () => {
    features.value = { ai: true, recording: false };
    await draw('recording');
    expect(host.innerHTML).toBe('');
  });

  it('needs the AI for the AI', async () => {
    features.value = { ai: false, recording: false };
    await draw('ai');
    expect(host.innerHTML).toBe('');
  });
});
