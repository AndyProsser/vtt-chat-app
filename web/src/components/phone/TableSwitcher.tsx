import { Flex, Text } from '@radix-ui/themes';
import { useEffect, useState } from 'react';

import { activityText, shownCount, showsDot } from '@vtt-chat-app/shared';
import { Icon, type IconName } from '@vtt-chat-app/ui-kit';
import { campaigns as loadCampaigns, canCreateTable } from '../../lib/phone/phoneApi.js';
import { usePhoneStore } from '../../lib/phone/phoneStore.js';
import type { CampaignItem } from '../../types/phone.js';
import { CreateTable } from './CreateTable.js';
import { JoinWithCode } from './JoinWithCode.js';
import { OpenTables } from './OpenTables.js';
import { TableCard } from './TableCard.js';

type Action = 'find' | 'code' | 'create';

/** Short labels so the three fit one row on a narrow phone; the full wording is each button's accessible name. */
const ACTIONS: { id: Action; label: string; short: string; icon: IconName }[] = [
  { id: 'find', label: 'Find a table', short: 'Find', icon: 'search' },
  { id: 'code', label: 'Join with a code', short: 'Join code', icon: 'key' },
  { id: 'create', label: 'Create a table', short: 'Create', icon: 'plus' },
];

/**
 * Where tables are managed, as the desktop's campaign switcher does: your tables (the same card as the desktop: your role, the
 * DM, the player count, the next session with its quick answer), then find an open table, join with a code, or
 * create one. Creating or joining reloads the list and goes straight to the new table.
 */
export function TableSwitcher({
  campaigns,
  currentId,
  onPick,
  canCreate: given,
}: {
  campaigns: CampaignItem[];
  currentId?: string;
  onPick: (id: string) => void;
  /** Whether this account may make a table. Left out, the switcher asks the server itself. */
  canCreate?: boolean;
}) {
  const activity = usePhoneStore((s) => s.activity);
  const level = usePhoneStore((s) => s.level);
  const [open, setOpen] = useState<Action>();
  const [asked, setAsked] = useState(true);
  useEffect(() => {
    if (given === undefined) void canCreateTable().then(setAsked, () => undefined);
  }, [given]);
  const canCreate = given ?? asked;
  // A new table is in the list before it is picked, even when reading the list fails: the menu depends on the
  // role in it (a DM who just created a table must not get the player's menu).
  const arrived = async (id: string, fallback: CampaignItem) => {
    const store = usePhoneStore.getState();
    try {
      store.setCampaigns(await loadCampaigns());
    } catch {
      if (!store.campaigns.some((c) => c.id === id))
        store.setCampaigns([...store.campaigns, fallback]);
    }
    onPick(id);
  };
  return (
    <Flex direction="column" gap="3">
      {campaigns.length === 0 && (
        <Text color="gray">
          You are not at a table yet. Ask your DM for an invite code, or find an open table.
        </Text>
      )}
      {campaigns.map((c) => (
        <TableCard
          key={c.id}
          table={c}
          current={c.id === currentId}
          unread={{
            text: activityText(shownCount(activity[c.id], level)),
            live: showsDot(activity[c.id], level),
          }}
          onPick={() => onPick(c.id)}
        />
      ))}

      <div className="phone-switch-actions" role="toolbar" aria-label="Table actions">
        {ACTIONS.map((a) => (
          <button
            key={a.id}
            type="button"
            className="phone-switch-action"
            aria-label={
              a.id === 'create' && !canCreate
                ? `${a.label}: only this server’s admin can create tables`
                : a.label
            }
            title={a.label}
            aria-pressed={open === a.id}
            disabled={a.id === 'create' && !canCreate}
            onClick={() => setOpen((now) => (now === a.id ? undefined : a.id))}
          >
            <Icon name={a.icon} size={18} />
            <span>{a.short}</span>
          </button>
        ))}
      </div>
      {!canCreate && (
        <p className="phone-switch-reason">
          Create is greyed out: only this server’s admin can create tables.
        </p>
      )}
      {open === 'find' && <OpenTables />}
      {open === 'code' && (
        <JoinWithCode
          onDone={(id) => void arrived(id, { id, name: 'Your new table', role: 'player' })}
        />
      )}
      {open === 'create' && (
        <CreateTable onDone={(id, name) => void arrived(id, { id, name, role: 'dm' })} />
      )}
    </Flex>
  );
}
