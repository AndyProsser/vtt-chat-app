import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { CampaignSummary } from '../../src/types/index.js';

/** One table in a table selector: who runs it, how many play, your role, and its next session. */
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => null) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => undefined) }));

const table = (extra: Partial<CampaignSummary> = {}): CampaignSummary => ({
  id: 'c1',
  name: 'Lanterns of Saltmarrow',
  role: 'player',
  description: '',
  allowJoin: true,
  bard: 'tavern',
  dmName: 'Rowan',
  dmUserId: 'u9',
  dmAvatarUrl: null,
  playerCount: 4,
  ...extra,
});
const session = {
  id: 's1',
  title: 'Finale',
  startsAt: Date.now() + 86_400_000,
  mine: 'yes' as const,
  notes: 'Bring the lantern map.',
  tally: { going: 2, late: 1, declined: 0, unconfirmed: 1 },
};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.matchMedia ??= ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => document.body.replaceChildren());

async function draw(props: {
  table?: CampaignSummary;
  current?: boolean;
  session?: typeof session;
  onChoose?: () => void;
  onRsvp?: (s: string) => void;
}): Promise<HTMLElement> {
  const { TableCard } = await import('../../src/components/TableCard.js');
  const host = document.createElement('div');
  document.body.append(host);
  await act(async () => {
    createRoot(host).render(
      <Theme>
        <TableCard
          table={props.table ?? table()}
          current={props.current ?? false}
          busy={false}
          session={props.session}
          onChoose={props.onChoose ?? (() => undefined)}
          onRsvp={props.onRsvp ?? (() => undefined)}
        />
      </Theme>,
    );
  });
  return host;
}
async function click(el: Element | null) {
  await act(async () => {
    el?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

describe('the card', () => {
  it('shows the name, the player count, the DM and the role', async () => {
    const host = await draw({});
    expect(host.querySelector('.vtt-table-name')?.textContent).toBe('Lanterns of Saltmarrow');
    expect(host.querySelector('.vtt-table-count')?.textContent).toContain('4');
    expect(host.querySelector('.vtt-table-dm')?.textContent).toContain('Rowan');
    expect(host.querySelector('[aria-label="You are a player here"]')).not.toBeNull();
  });

  it('marks the tables you run with the DM role', async () => {
    const host = await draw({ table: table({ role: 'dm', dmName: 'Andy' }) });
    expect(host.querySelector('[aria-label="You are the DM here"]')).not.toBeNull();
  });

  it('shows the DM as initials when there is no picture, and copes with no count', async () => {
    const host = await draw({ table: table({ dmAvatarUrl: null, playerCount: undefined }) });
    expect(host.querySelector('.vtt-table-dm .vtt-mini-av')?.textContent).toBe('R');
    expect(host.querySelector('.vtt-table-count')).toBeNull();
  });

  it('shows the current table by styling, not a tick', async () => {
    const host = await draw({ current: true });
    expect(host.querySelector('.vtt-table')?.getAttribute('data-current')).toBe('true');
    expect(host.querySelector('[aria-label="Current"]')).toBeNull();
  });

  it('keeps a long name on one line, with the whole name on hover', async () => {
    const long = 'Lanterns of Saltmarrow (session4-0.6.4 1125-0956)';
    const host = await draw({ table: table({ name: long }) });
    expect(host.querySelector('.vtt-table-name')?.getAttribute('title')).toBe(long);
  });
});

describe('choosing', () => {
  it('chooses the table when the card is pressed', async () => {
    const onChoose = vi.fn();
    const host = await draw({ onChoose });
    await click(host.querySelector('button.vtt-table-main'));
    expect(onChoose).toHaveBeenCalledOnce();
  });

  it('does not choose the table when the current one is pressed again', async () => {
    const onChoose = vi.fn();
    const host = await draw({ onChoose, current: true });
    await click(host.querySelector('button.vtt-table-main'));
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('answering a session does not choose the table', async () => {
    const onChoose = vi.fn();
    const onRsvp = vi.fn();
    const host = await draw({ onChoose, onRsvp, session });
    await click(host.querySelector('button[aria-label="Running late"]'));
    expect(onRsvp).toHaveBeenCalledWith('late');
    expect(onChoose).not.toHaveBeenCalled();
    await click(host.querySelector('.vtt-table-session'));
    expect(onChoose).not.toHaveBeenCalled();
  });
});

describe('the session strip', () => {
  it('shows the next session under the card, with your answer pressed', async () => {
    const host = await draw({ session });
    expect(host.querySelector('.vtt-table-when')?.textContent).toContain('Finale');
    expect(
      host.querySelector('button[aria-label="Can make it"]')?.getAttribute('aria-pressed'),
    ).toBe('true');
  });
  it('has no strip when there is no session', async () => {
    expect((await draw({})).querySelector('.vtt-table-session')).toBeNull();
  });
});

describe('the session details', () => {
  it('lists the description and the four counts', async () => {
    const { SessionDetails } = await import('../../src/components/TableCard.js');
    const host = document.createElement('div');
    document.body.append(host);
    await act(async () => {
      createRoot(host).render(<SessionDetails session={session} />);
    });
    const text = host.textContent ?? '';
    expect(text).toContain('Bring the lantern map.');
    expect(text).toMatch(/Going\s*2/);
    expect(text).toMatch(/Late\s*1/);
    expect(text).toMatch(/Declined\s*0/);
    expect(text).toMatch(/Not confirmed\s*1/);
  });
  it('leaves out what it does not know', async () => {
    const { SessionDetails } = await import('../../src/components/TableCard.js');
    const host = document.createElement('div');
    document.body.append(host);
    await act(async () => {
      createRoot(host).render(
        <SessionDetails
          session={{ ...session, notes: '  ', tally: { ...session.tally, unconfirmed: null } }}
        />,
      );
    });
    expect(host.textContent).not.toContain('Not confirmed');
    expect(host.querySelector('.vtt-table-notes')).toBeNull();
  });
});
