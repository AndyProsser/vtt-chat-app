import { DropdownMenu, Tooltip } from '@radix-ui/themes';
import { UsersRound } from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import { useServerDown } from '../hooks/useServerDown.js';
import { createPortal } from 'react-dom';

import { useGroupDrag } from '../hooks/useGroupDrag.js';
import { avatarColor } from '../lib/avatarColor.js';
import { asideToggle } from '../lib/aside.js';
import { canAskToMute } from '../lib/muteRequest.js';
import { useMuteAskStore } from '../lib/muteAskStore.js';
import { groupNameOf, moveTargets, railSections } from '../lib/groups.js';
import { initials, memberAvatar } from '../lib/rail.js';
import { useTableStore } from '../lib/tableStore.js';
import { GroupRename } from './GroupRename.js';
import { Portrait } from './Portrait.js';
import { RailAvatar } from './RailAvatar.js';
import { usePortraitsAvailable } from '../hooks/usePortrait.js';

/**
 * Everyone at the table, stacked: the DM pinned on top, then the groups with a horizontal rule between
 * them. The DM drags a player onto another group, or onto the new-group target at the foot, and one
 * button there brings everyone back together. A SPLIT pill above each group renames or removes it (the Voice Groups
 * window is gone). Players just see who is with whom.
 */
export function AvatarRail({ dm, selfId = null }: { dm: boolean; selfId?: string | null }) {
  const startAsk = useMuteAskStore((s) => s.start);
  const portraits = usePortraitsAvailable();
  const members = useTableStore((s) => s.members);
  const view = useTableStore((s) => s.parties);
  const sections = useMemo(() => railSections(members, view), [members, view]);
  const host = members.find((m) => m.role === 'dm');
  const { drag, error, send, begin, moveTo } = useGroupDrag();
  // Keyboard: Enter or Space on a focused person opens a menu of groups to move them to.
  const [menuFor, setMenuFor] = useState<string>();
  const down = useServerDown();
  return (
    <nav
      className={down ? 'vtt-rail vtt-rail-stale' : 'vtt-rail'}
      aria-label={down ? 'People at the table (as last seen)' : 'People at the table'}
    >
      {host && (
        <div className="vtt-rail-item">
          <RailAvatar
            member={host}
            partyId={undefined}
            groupName={undefined}
            aside={view.aside?.dmId === host.userId}
          />
        </div>
      )}
      {sections.map((section, i) => (
        <Fragment key={section.id}>
          {(i > 0 || host) && <hr className="vtt-rail-sep" />}
          {dm && section.id !== 'main' && (
            <div className="vtt-rail-item">
              <GroupRename
                name={section.name}
                colour={view.parties.find((p) => p.id === section.id)?.colour ?? 0}
                onRename={(name) => void send('party.rename', { partyId: section.id, name })}
                onRemove={() => void send('party.delete', { partyId: section.id })}
              />
            </div>
          )}
          <div
            data-lane={dm ? section.id : undefined}
            className={
              drag?.over === section.id ? 'vtt-rail-lane vtt-rail-lane-over' : 'vtt-rail-lane'
            }
            aria-label={section.name}
          >
            {section.members.length === 0 && <span className="vtt-rail-empty" aria-hidden />}
            {section.members.map((m) => (
              <div
                key={m.userId}
                className={
                  drag?.member.userId === m.userId
                    ? 'vtt-rail-item vtt-rail-lifted'
                    : 'vtt-rail-item'
                }
                onPointerDown={dm ? (e) => begin(m, e) : undefined}
                onDoubleClick={
                  dm
                    ? () => void send('party.aside', { userId: asideToggle(view, m.userId) })
                    : undefined
                }
                title={dm ? 'Double-click for a private talk' : undefined}
                {...(dm
                  ? {
                      tabIndex: 0,
                      onKeyDown: (e: React.KeyboardEvent) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setMenuFor(m.userId);
                        }
                      },
                    }
                  : {})}
              >
                <RailAvatar
                  member={m}
                  dmPortraits={dm && portraits}
                  partyId={section.id === 'main' ? undefined : section.id}
                  groupName={groupNameOf(view, m.userId)}
                  aside={view.aside?.playerId === m.userId}
                />
                {dm && (
                  <DropdownMenu.Root
                    open={menuFor === m.userId}
                    onOpenChange={(o) => !o && setMenuFor(undefined)}
                  >
                    <DropdownMenu.Trigger>
                      <span className="vtt-menu-anchor" aria-hidden />
                    </DropdownMenu.Trigger>
                    <DropdownMenu.Content size="1" side="right">
                      <DropdownMenu.Label>
                        Move {m.character?.name ?? m.displayName} to
                      </DropdownMenu.Label>
                      <DropdownMenu.Item
                        onSelect={() =>
                          void send('party.aside', { userId: asideToggle(view, m.userId) })
                        }
                      >
                        {view.aside?.playerId === m.userId
                          ? 'End the private talk'
                          : 'Talk privately'}
                      </DropdownMenu.Item>
                      {canAskToMute(m, selfId) && (
                        <DropdownMenu.Item
                          onSelect={() => {
                            startAsk(m.userId, m.character?.name ?? m.displayName, Date.now());
                            void send('player.mute', { userId: m.userId });
                          }}
                        >
                          Ask to mute
                        </DropdownMenu.Item>
                      )}
                      <DropdownMenu.Separator />
                      {moveTargets(sections, m.userId).map((t) => (
                        <DropdownMenu.Item key={t.id} onSelect={() => moveTo(m, t.id)}>
                          {t.label}
                        </DropdownMenu.Item>
                      ))}
                    </DropdownMenu.Content>
                  </DropdownMenu.Root>
                )}
              </div>
            ))}
          </div>
        </Fragment>
      ))}
      {dm && (
        <>
          <hr className="vtt-rail-sep" />
          <div className="vtt-rail-item">
            <div
              data-lane="new"
              className={drag?.over === 'new' ? 'vtt-rail-new vtt-rail-new-over' : 'vtt-rail-new'}
              title="Drag a player here to start a new group"
              aria-label="Start a new group: drag a player here"
            >
              <UsersRound size={16} aria-hidden />
            </div>
            {view.split && (
              <Tooltip content="Bring everyone back together">
                <button
                  type="button"
                  className="vtt-pill-status vtt-pill-dashed"
                  data-status="offline"
                  aria-label="Bring everyone back together"
                  onClick={() => void send('party.reset', {})}
                >
                  REUNITE
                </button>
              </Tooltip>
            )}
            {error && (
              <span className="vtt-muted" role="alert">
                !
              </span>
            )}
          </div>
        </>
      )}
      {drag &&
        createPortal(
          <div className="vtt-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden>
            <i className="vtt-chip-av" style={{ background: avatarColor(drag.member.userId) }}>
              <Portrait
                avatarUrl={memberAvatar(drag.member)}
                fallback={initials(drag.member.character?.name ?? drag.member.displayName)}
                size={12}
              />
            </i>
            <span>{drag.member.character?.name ?? drag.member.displayName}</span>
          </div>,
          document.body,
        )}
    </nav>
  );
}
