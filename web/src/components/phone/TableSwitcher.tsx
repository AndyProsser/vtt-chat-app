import { Card, Flex, Text } from '@radix-ui/themes';
import { useEffect, useState } from 'react';

import { Icon, type IconName } from '@vtt-chat-app/ui-kit';
import { campaigns as loadCampaigns, canCreateTable } from '../../lib/phone/phoneApi.js';
import { usePhoneStore } from '../../lib/phone/phoneStore.js';
import type { CampaignItem } from '../../types/phone.js';
import { CreateTable } from './CreateTable.js';
import { JoinWithCode } from './JoinWithCode.js';
import { NextSessionRow } from './NextSessionRow.js';
import { OpenTables } from './OpenTables.js';

type Action = 'find' | 'code' | 'create';

const ACTIONS: { id: Action; label: string; icon: IconName }[] = [
  { id: 'find', label: 'Find a table', icon: 'search' },
  { id: 'code', label: 'Join with a code', icon: 'key' },
  { id: 'create', label: 'Create a table', icon: 'plus' },
];

/**
 * Where tables are managed, as the desktop's campaign switcher does: your tables (crown on the ones you run, a tick
 * on the one you are in, the next session with its quick answer), then find an open table, join with a code, or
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
          You are not in a campaign yet. Ask your DM for an invite code, or find an open table.
        </Text>
      )}
      {campaigns.map((c) => (
        <div key={c.id} className="phone-picker-item">
          <Card asChild size="2">
            <button
              type="button"
              className="phone-card-button"
              aria-current={c.id === currentId ? 'true' : undefined}
              onClick={() => onPick(c.id)}
            >
              <Flex align="center" gap="2">
                {c.role === 'dm' && (
                  <span className="phone-dm-crown" title="You are the DM">
                    <Icon name="crown" size={16} />
                    <span className="phone-visually-hidden">You are the DM</span>
                  </span>
                )}
                <Text size="4" weight="medium" className="phone-picker-name">
                  {c.name}
                </Text>
                {c.dmName && c.role !== 'dm' && (
                  <Text size="2" color="gray">
                    GM {c.dmName}
                  </Text>
                )}
                {c.id === currentId && <Icon name="check" size={16} />}
              </Flex>
            </button>
          </Card>
          <NextSessionRow campaignId={c.id} />
        </div>
      ))}

      <div className="phone-switch-actions" role="toolbar" aria-label="Table actions">
        {ACTIONS.map((a) => (
          <button
            key={a.id}
            type="button"
            className="phone-switch-action"
            aria-pressed={open === a.id}
            disabled={a.id === 'create' && !canCreate}
            onClick={() => setOpen((now) => (now === a.id ? undefined : a.id))}
          >
            <Icon name={a.icon} size={18} />
            <span>{a.label}</span>
            {a.id === 'create' && !canCreate && (
              <span className="phone-switch-reason">
                only this server’s admin can create tables
              </span>
            )}
          </button>
        ))}
      </div>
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
