import { Popover, Tabs } from '@radix-ui/themes';
import {
  Backpack,
  ChevronDown,
  ChevronRight,
  Inbox,
  List,
  ListChecks,
  ListTodo,
  Plus,
  Trash2,
  User,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  canConfirm,
  isConfirmed,
  LOOT_FILTER_LABEL,
  lootGroups,
  needsConfirming,
  takenGroups,
  unconfirmedCount,
} from '@vtt-chat-app/shared';
import { Fragment, useEffect, useMemo, useState } from 'react';

import { useAccount } from '../hooks/useAccount.js';
import { useCampaignQuery } from '../hooks/useCampaignQuery.js';
import { useTableFeed } from '../hooks/useTableFeed.js';
import { useLeaving } from '../hooks/useLeaving.js';
import {
  defaultFilter,
  filterLoot,
  filtersFor,
  smartLootFilter,
  type LootFilter,
} from '../lib/lootFilter.js';
import { watchInventoryTabRequests } from '../lib/inventoryRequest.js';
import { HeaderActions } from './HeaderActions.js';
import { isDm } from '../lib/tableModel.js';
import { useTableStore } from '../lib/tableStore.js';
import { itemLabel } from '../lib/timeline.js';
import { accountErrorMessage, campaignApi } from '../lib/tauriBridge.js';
import type { LootItem } from '../types/index.js';
import { ItemIcon } from './ItemIcon.js';
import { LootActions } from './LootActions.js';
import { SplitButton, SplitFieldset, useCoinSplit } from './CoinSplit.js';
import { LootWorkbench } from './LootWorkbench.js';
import { PreparedLoot } from './PreparedLoot.js';
import { onShelf, onTable } from '../lib/lootCommand.js';
import { RoundCheck } from './RoundCheck.js';
import { ToolButton } from './ToolButton.js';
import { EmptyState } from './EmptyState.js';

const FILTER_ICON = {
  available: Inbox,
  taken: UserCheck,
  all: List,
  own: User,
  party: Users,
  unconfirmed: ListTodo,
} as const;

/**
 * The party inventory: a shared pool. The DM drops items and coin (a roll, the SRD catalog or
 * custom); a player grabs an item for themselves or for the party, and every grab shows who took
 * it. Coin can be split equally (by default among every player, online or not). It does not touch
 * anyone's character sheet.
 */
export function LootPanel({ embedded = false }: { embedded?: boolean }) {
  useTableFeed(!embedded);
  const { status } = useAccount();
  const members = useTableStore((s) => s.members);
  const dm = isDm(members, status?.userId ?? null);
  const players = useMemo(() => members.filter((m) => m.role === 'player'), [members]);
  const { data, error, reload } = useCampaignQuery<{ loot: LootItem[] }>('loot', ['loot.']);
  // Opens where there is something to do (to confirm, else available, else mine), decided once the list and who you are are known,
  // and then left alone: it must not jump while you tick items off.
  const [pickedFilter, setPickedFilter] = useState<LootFilter>();
  const [auto, setAuto] = useState<LootFilter>();
  const [adding, setAdding] = useState(false);
  // /take and /stash ask for a tab (see inventoryRequest).
  useEffect(() => watchInventoryTabRequests(setPickedFilter), []);
  const ready = data !== undefined && status?.userId != null && members.length > 0;
  useEffect(() => {
    if (auto === undefined && ready) setAuto(smartLootFilter(data.loot, status.userId, dm));
  }, [auto, ready, data, status?.userId, dm]);
  const filter = pickedFilter ?? auto ?? defaultFilter(dm);
  // An error belongs to the item it came from when there is one, so it shows right under that item (a long list
  // would hide a banner at the top); otherwise it is the banner's.
  const [actionError, setActionError] = useState<{ id?: string; text: string }>();

  async function run(call: () => Promise<unknown>, itemId?: string) {
    try {
      setActionError(undefined);
      await call();
      reload();
    } catch (e) {
      setActionError({ ...(itemId ? { id: itemId } : {}), text: accountErrorMessage(e) });
    }
  }
  const split = useCoinSplit(players, reload);
  const problem = error ?? (actionError?.id ? undefined : actionError?.text);
  const view = filtersFor(dm).includes(filter) ? filter : defaultFilter(dm);
  // The DM's list also holds what is prepared and not yet dropped: that is the shelf, not the table.
  const loot = useMemo(() => (data ? onTable(data.loot) : undefined), [data]);
  const prepared = useMemo(() => (data && dm ? onShelf(data.loot) : []), [data, dm]);
  const filtered = useMemo(
    () => filterLoot(loot ?? [], view, status?.userId ?? null),
    [loot, view, status?.userId],
  );
  const order = useMemo(() => (loot ?? []).map((i) => i.id), [loot]);
  const leaving = useLeaving(filtered, order, view);
  // New and All are grouped (see lootGroups); only New has the mark-all button, which makes copying to a sheet easier.
  const newCount = unconfirmedCount(loot ?? [], status?.userId ?? null);
  const nameOf = (userId: string) => {
    const m = members.find((x) => x.userId === userId);
    return m?.character?.name ?? m?.displayName ?? 'Someone';
  };
  const groups =
    dm && view === 'taken'
      ? takenGroups(leaving, nameOf)
      : lootGroups(view, leaving, dm)?.map((g) => ({ ...g, key: g.label }));
  const shown = groups ? groups.flatMap((g) => g.items) : leaving;
  // The DM's Taken groups can be folded away; a group stays folded as items come and go.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggleGroup = (key: string) =>
    setCollapsed((now) => {
      const next = new Set(now);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const renderItem = (item: (typeof shown)[number]) => {
    const open = !item.claimedBy;
    const className = [
      'vtt-loot',
      open ? '' : 'vtt-loot-taken',
      item.leaving ? 'vtt-loot-leaving' : '',
    ]
      .filter(Boolean)
      .join(' ');
    return (
      <Fragment key={item.id}>
        <div className={className} aria-hidden={item.leaving}>
          <div className="vtt-loot-row">
            <ItemIcon type={item.itemType} rarity={item.rarity} size={22} />
            <div className="vtt-loot-text" style={{ flex: 1 }}>
              <b>{itemLabel(item, members)}</b>
              {item.description && <span className="vtt-muted">{item.description}</span>}
            </div>
            <div className="vtt-drawer-row">
              <LootActions
                item={item}
                selfId={status?.userId ?? null}
                dm={dm}
                players={players}
                onDone={reload}
                disabled={isConfirmed(item, status?.userId ?? null)}
              />
              {open && item.kind === 'coin' && <SplitButton onClick={() => split.start(item.id)} />}
              {dm && (
                <ToolButton
                  label={
                    item.locked
                      ? 'A player has claimed this on their character sheet, so it cannot be removed'
                      : 'Remove it'
                  }
                  danger
                  disabled={item.locked === true}
                  onClick={() => void run(() => campaignApi('DELETE', `loot/${item.id}`), item.id)}
                >
                  <Trash2 size={14} />
                </ToolButton>
              )}
              {canConfirm(item, status?.userId ?? null, dm) && (
                <RoundCheck
                  checked={isConfirmed(item, status?.userId ?? null)}
                  onChange={(v) =>
                    void run(() => campaignApi('POST', `loot/${item.id}/confirm`, { confirmed: v }))
                  }
                />
              )}
            </div>
          </div>
          {actionError?.id === item.id && (
            <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
              {actionError.text}
            </div>
          )}
          {split.itemId === item.id && (
            <SplitFieldset split={split} players={players} item={item} />
          )}
        </div>
      </Fragment>
    );
  };

  return (
    <div className="vtt-inventory">
      <div className="vtt-panel-head">
        {!embedded && (
          <h2 className="vtt-head vtt-panel-title">
            <Backpack size={18} style={{ verticalAlign: '-3px' }} /> Party inventory
          </h2>
        )}
        <HeaderActions>
          {dm && (
            <Popover.Root open={adding} onOpenChange={setAdding}>
              <Popover.Trigger>
                <ToolButton label="Add loot">
                  <Plus size={14} />
                </ToolButton>
              </Popover.Trigger>
              <Popover.Content size="1" align="end" className="vtt-panel-add-pop">
                <LootWorkbench
                  onDropped={() => {
                    reload();
                    setAdding(false);
                  }}
                  players={players}
                />
              </Popover.Content>
            </Popover.Root>
          )}
        </HeaderActions>
      </div>
      {problem && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {problem}
        </div>
      )}
      <Tabs.Root value={view} onValueChange={(v) => setPickedFilter(v as LootFilter)}>
        <Tabs.List size="1">
          {filtersFor(dm).map((f) => {
            const Icon = FILTER_ICON[f];
            return (
              <Tabs.Trigger key={f} value={f}>
                <Icon size={13} aria-hidden style={{ marginRight: 4 }} />
                {LOOT_FILTER_LABEL[f]}
                {f === 'unconfirmed' && newCount > 0 ? ` (${newCount})` : ''}
              </Tabs.Trigger>
            );
          })}
        </Tabs.List>
      </Tabs.Root>
      {data &&
        shown.length === 0 &&
        (loot?.length === 0 ? (
          <EmptyState>Nothing in the pool yet.</EmptyState>
        ) : view === 'available' ? (
          <p className="vtt-muted">Nothing left to take.</p>
        ) : view === 'unconfirmed' ? (
          <p className="vtt-muted">
            Everything you hold is on your sheet. Look under Available for what is left to take.
          </p>
        ) : (
          <p className="vtt-muted">Nothing matches this filter.</p>
        ))}
      {groups
        ? groups.map((g) => {
            const folded = collapsed.has(g.key);
            return (
              <Fragment key={g.key}>
                <div className="vtt-loot-group">
                  <h3>
                    {dm && view === 'taken' ? (
                      <button
                        type="button"
                        className="vtt-loot-fold"
                        aria-expanded={!folded}
                        onClick={() => toggleGroup(g.key)}
                      >
                        {folded ? (
                          <ChevronRight size={14} aria-hidden />
                        ) : (
                          <ChevronDown size={14} aria-hidden />
                        )}
                        {g.label} ({g.items.length})
                      </button>
                    ) : (
                      <>
                        {g.label} ({g.items.length})
                      </>
                    )}
                  </h3>
                  {g.markAll && (
                    <ToolButton
                      className="vtt-tool-wide"
                      label={`Mark all ${g.items.length} in ${g.label} as claimed on my character sheet`}
                      onClick={() =>
                        void run(async () => {
                          for (const it of g.items)
                            if (!it.leaving && needsConfirming(it, status?.userId ?? null))
                              await campaignApi('POST', `loot/${it.id}/confirm`, {
                                confirmed: true,
                              });
                        })
                      }
                    >
                      <ListChecks size={14} />
                    </ToolButton>
                  )}
                </div>
                {!folded && g.items.map(renderItem)}
              </Fragment>
            );
          })
        : shown.map(renderItem)}
      <PreparedLoot items={prepared} onChanged={reload} />
      <p className="vtt-attribution">
        Item names and rules text: System Reference Document 5.1 © Wizards of the Coast LLC,
        CC-BY-4.0.
      </p>
    </div>
  );
}
