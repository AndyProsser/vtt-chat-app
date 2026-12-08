import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TableNotices } from '../../src/types/tableNotices.js';

const bridge = vi.hoisted(() => ({
  say: (_: TableNotices) => {},
  recordingControl: vi.fn(async () => {}),
  statusSet: vi.fn(async () => {}),
  tableDismissResume: vi.fn(async () => {}),
  tableEndSession: vi.fn(async () => {}),
  tableStay: vi.fn(async () => {}),
}));

vi.mock('../../src/lib/tauriBridge.js', () => ({
  ...bridge,
  tableNoticesGet: async () => ({
    warning: null,
    offerHangUp: false,
    afterRecording: false,
    offerResume: false,
  }),
  onTableNotices: async (handler: (n: TableNotices) => void) => {
    bridge.say = handler;
    return () => {};
  },
}));

import { TableNoticeBanners } from '../../src/components/TableNoticeBanners.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const draw = async (notices: Partial<TableNotices>, dm = false) => {
  await act(async () =>
    root.render(
      <Theme>
        <TableNoticeBanners dm={dm} />
      </Theme>,
    ),
  );
  await act(async () =>
    bridge.say({
      warning: null,
      offerHangUp: false,
      afterRecording: false,
      offerResume: false,
      ...notices,
    }),
  );
};
const press = (label: string) =>
  act(async () => {
    [...host.querySelectorAll('button')].find((b) => b.textContent === label)!.click();
  });
const labels = () => [...host.querySelectorAll('button')].map((b) => b.textContent);

describe('TableNoticeBanners', () => {
  it('shows nothing when there is nothing to say', async () => {
    await draw({});
    expect(host.textContent).toBe('');
  });

  it('counts down and lets the player stay or leave', async () => {
    await draw({ warning: { reason: 'quiet', deadlineMs: Date.now() + 60_000 } }, true);
    expect(host.textContent).toContain('Going offline in 60s');
    expect(labels()).toEqual(['Stay connected', 'Hang up now']);
    await press('Stay connected');
    expect(bridge.tableStay).toHaveBeenCalled();
    await press('Hang up now');
    expect(bridge.statusSet).toHaveBeenCalledWith('offline');
  });

  it("shows the DM's End Session as a Stay countdown beside Hang Up", async () => {
    await draw({ warning: { reason: 'dm-hang-up', deadlineMs: Date.now() + 60_000 } });
    expect(host.textContent).toContain('The DM ended the session.');
    expect(labels()).toEqual(['Stay (60s)', 'Hang Up']);
    await press('Stay (60s)');
    expect(bridge.tableStay).toHaveBeenCalled();
  });

  it('gives players Hang Up once the session is over', async () => {
    await draw({ offerHangUp: true, afterRecording: true });
    expect(host.textContent).toContain('Session over. Recording will process soon.');
    expect(labels()).toEqual(['Hang Up']);
    await press('Hang Up');
    expect(bridge.statusSet).toHaveBeenCalledWith('offline');
  });

  it('gives the DM End Session in front of Hang Up', async () => {
    await draw({ offerHangUp: true }, true);
    expect(host.textContent).not.toContain('Recording will process');
    expect(labels()).toEqual(['End Session', 'Hang Up']);
    await press('End Session');
    expect(bridge.tableEndSession).toHaveBeenCalled();
  });

  it('offers to resume a paused recording', async () => {
    await draw({ offerResume: true }, true);
    await press('Resume recording');
    expect(bridge.recordingControl).toHaveBeenCalledWith('resume');
    await press('Not yet');
    expect(bridge.tableDismissResume).toHaveBeenCalled();
  });
});
