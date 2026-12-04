// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AsideStrip } from '../../../src/components/phone/AsideStrip.js';
import { usePhoneStore } from '../../../src/lib/phone/phoneStore.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  usePhoneStore.setState({
    userId: 'p2',
    members: [{ userId: 'p1', displayName: 'Pat', role: 'player' } as never],
  });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const draw = () =>
  act(async () => {
    root.render(createElement(Theme, null, createElement(AsideStrip)));
  });

describe('the phone’s private-talk strip', () => {
  it('says nothing when there is no talk', async () => {
    usePhoneStore.setState({ parties: { parties: [], assignments: {}, aside: null } });
    await draw();
    expect(host.textContent).toBe('');
  });
  it('tells a bystander who is being spoken to, and how long it has run, with no End button', async () => {
    usePhoneStore.setState({
      parties: {
        parties: [],
        assignments: {},
        aside: { dmId: 'dm', playerId: 'p1', startedAt: Date.now() - 130_000 },
      },
    });
    await draw();
    expect(host.textContent).toContain('The DM is speaking privately with Pat');
    expect(host.textContent).not.toContain('Chat still works');
    expect(host.querySelector('.phone-aside-clock')?.textContent).toMatch(/^2:1\d$/);
    expect(host.querySelector('button')).toBeNull();
  });
});
