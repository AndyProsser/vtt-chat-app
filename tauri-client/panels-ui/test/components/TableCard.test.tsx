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
  tally: { going: 2, late: 1, declined: 0 },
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
  it('shows the count of players who answered as a badge on each answer button, and none for zero', async () => {
    const host = await draw({ session });
    const badge = (label: string) =>
      host.querySelector(`button[aria-label="${label}"] .vtt-badge`)?.textContent;
    expect(badge('Can make it')).toBe('2');
    expect(badge('Running late')).toBe('1');
    expect(badge("Can't make it")).toBeUndefined();
    expect(host.querySelector('button[aria-label="Can make it"]')?.getAttribute('title')).toBe(
      'Can make it: 2',
    );
  });
  it('says 9+ for a big table', async () => {
    const host = await draw({
      session: { ...session, tally: { going: 14, late: 0, declined: 0 } },
    });
    expect(host.querySelector('button[aria-label="Can make it"] .vtt-badge')?.textContent).toBe(
      '9+',
    );
  });
  it('dims the answers you did not give, which still work', async () => {
    const onRsvp = vi.fn();
    const host = await draw({ session, onRsvp });
    const dim = (label: string) =>
      host.querySelector(`button[aria-label="${label}"]`)?.getAttribute('data-dim');
    expect(dim('Can make it')).toBeNull();
    expect(dim('Running late')).toBe('true');
    expect(dim("Can't make it")).toBe('true');
    await click(host.querySelector('button[aria-label="Running late"]'));
    expect(onRsvp).toHaveBeenCalledWith('late');
  });
  it('dims nothing before you have answered', async () => {
    const host = await draw({ session: { ...session, mine: null as never } });
    expect(host.querySelectorAll('[data-dim]')).toHaveLength(0);
  });
  it('disables the answers at a table you run: the session exists because the DM confirmed it', async () => {
    const host = await draw({ table: table({ role: 'dm' }), session });
    const buttons = host.querySelectorAll<HTMLButtonElement>('.vtt-rsvp button');
    expect(buttons).toHaveLength(3);
    expect([...buttons].every((b) => b.disabled)).toBe(true);
    expect(buttons[0]?.querySelector('.vtt-badge')?.textContent).toBe('2');
  });
});

describe('the session details', () => {
  it('shows only the description, with no counts', async () => {
    const { SessionDetails } = await import('../../src/components/TableCard.js');
    const host = document.createElement('div');
    document.body.append(host);
    await act(async () => {
      createRoot(host).render(<SessionDetails notes="Bring the lantern map." />);
    });
    expect(host.textContent).toBe('Bring the lantern map.');
  });
  it('is only on hover when there is a description', async () => {
    const withNotes = await draw({ session });
    expect(withNotes.querySelector('.vtt-table-when')?.getAttribute('tabindex')).toBe('0');
    document.body.replaceChildren();
    const without = await draw({ session: { ...session, notes: '  ' } });
    expect(without.querySelector('.vtt-table-when')?.getAttribute('tabindex')).toBeNull();
  });
});
