import { Button, Flex, Text, VisuallyHidden } from '@radix-ui/themes';
import { actionIconName, Icon, useLanguageSwitches } from '@vtt-chat-app/ui-kit';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';

import { useIsDm } from '../../hooks/useIsDm.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useMarkRead } from '../../hooks/useMarkRead.js';
import { whisperPeer } from '../../lib/phone/chat.js';
import { cardsByLine } from '../../lib/phone/lootCards.js';
import {
  KIND_CLASS,
  languageCaption,
  languageStyle,
  isMine,
  lineKind,
  lineText,
} from '../../lib/phone/lineStyle.js';
import type { SayOptions } from '../../lib/phone/socket.js';
import { lineTime } from '../../lib/phone/format.js';
import { chatHistory, handouts, lootItems } from '../../lib/phone/phoneApi.js';
import { usePhoneStore } from '../../lib/phone/phoneStore.js';
import type { ChatLine } from '../../types/phone.js';
import { Composer } from './Composer.js';
import { AsideStrip } from './AsideStrip.js';
import { HandoutChatCard } from './HandoutChatCard.js';
import { WhisperHandoutCard } from './WhisperHandoutCard.js';
import { LootChatCard } from './LootChatCard.js';
import { MembersRail } from './MembersRail.js';

const PAGE = 50;

/** The table's chat, with your whispers in line. Newest at the bottom, like every chat. */
export function ChatTab({
  campaignId,
  say,
}: {
  campaignId: string;
  say: (text: string, o?: SayOptions) => boolean;
}) {
  const lines = usePhoneStore((s) => s.lines);
  const members = usePhoneStore((s) => s.members);
  const userId = usePhoneStore((s) => s.userId) ?? '';
  const live = usePhoneStore((s) => s.live);
  const notices = usePhoneStore((s) => s.notices);
  const lootRev = usePhoneStore((s) => s.lootRev);
  const handoutsRev = usePhoneStore((s) => s.handoutsRev);
  const dm = useIsDm(campaignId);
  // The chat is on screen: this table's count stays clear on the other devices too.
  useMarkRead(campaignId, lines.length);
  const clearActivity = usePhoneStore((s) => s.clearActivity);
  useEffect(() => clearActivity(campaignId), [campaignId, lines.length, clearActivity]);
  const shared = useLoad(() => handouts(campaignId), `${campaignId}:${handoutsRev}`);
  const loot = useLoad(() => lootItems(campaignId), `${campaignId}:${lootRev}`);
  const [more, setMore] = useState<'idle' | 'loading' | 'done'>('idle');
  const bottom = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  const names = useMemo(() => new Map(members.map((m) => [m.userId, m.displayName])), [members]);
  const now = Date.now();
  // Loot cards sit among the lines by drop time; the server's list is the source, so they survive a restart.
  const cards = useMemo(
    () =>
      cardsByLine(
        lines,
        loot.data ?? [],
        shared.data ?? [],
        more === 'done' || lines.length < PAGE,
      ),
    [lines, loot.data, shared.data, more],
  );
  const cardRow = (after: string | null) =>
    (cards.get(after) ?? []).map((card) =>
      card.kind === 'loot' ? (
        <LootChatCard
          key={`loot-${card.item.id}`}
          item={card.item}
          members={members}
          selfId={userId || null}
          dm={dm}
          campaignId={campaignId}
          onDone={loot.reload}
        />
      ) : (
        <HandoutChatCard key={`handout-${card.item.id}`} item={card.item} />
      ),
    );

  useEffect(() => {
    if (stick.current) bottom.current?.scrollIntoView({ block: 'end' });
  }, [lines.length]);

  async function earlier() {
    const oldest = lines[0];
    if (!oldest) return;
    setMore('loading');
    try {
      const older = await chatHistory(campaignId, oldest.at);
      usePhoneStore.getState().addLines(older);
      setMore(older.length < 50 ? 'done' : 'idle');
    } catch {
      setMore('idle');
    }
  }

  return (
    <div className="phone-chat">
      <AsideStrip />
      <MembersRail members={members} />
      <div className="phone-chat-body">
        <div
          className="phone-chat-scroll"
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
        >
          {lines.length >= PAGE && more !== 'done' && (
            <Button
              variant="ghost"
              size="1"
              loading={more === 'loading'}
              onClick={() => void earlier()}
            >
              Earlier messages
            </Button>
          )}
          {lines.length === 0 && (
            <Text color="gray" align="center" mt="6">
              Nothing here yet. Say something to your table.
            </Text>
          )}
          {notices
            .filter((n) => n.after === null || !lines.some((l) => l.id === n.after))
            .map((n) => (
              <Text
                key={n.id}
                size="1"
                color="gray"
                align="center"
                className="phone-notice"
                role="status"
              >
                {n.text}
              </Text>
            ))}
          {cardRow(null)}
          {lines.map((line) => (
            <Fragment key={line.id}>
              <Line line={line} userId={userId} names={names} now={now} campaignId={campaignId} />
              {cardRow(line.id)}
              {notices
                .filter((n) => n.after === line.id)
                .map((n) => (
                  <Text
                    key={n.id}
                    size="1"
                    color="gray"
                    align="center"
                    className="phone-notice"
                    role="status"
                  >
                    {n.text}
                  </Text>
                ))}
            </Fragment>
          ))}
          <div ref={bottom} />
        </div>
        {live !== 'live' && (
          <Text size="1" color="amber" className="phone-live-note" role="status">
            {live === 'connecting'
              ? 'Connecting…'
              : 'Offline. Reconnecting when you have a signal.'}
          </Text>
        )}
        <Composer campaignId={campaignId} selfId={userId} members={members} say={say} />
      </div>
    </div>
  );
}

function Line({
  line,
  userId,
  names,
  now,
  campaignId,
}: {
  campaignId: string;
  line: ChatLine;
  userId: string;
  names: Map<string, string>;
  now: number;
}) {
  const mine = isMine(line, userId);
  const sentByMe = line.speaker !== undefined && line.fromId === userId;
  const peer = whisperPeer(line, userId);
  const whisper = line.toId !== null;
  const switches = useLanguageSwitches();
  const kind = lineKind(line);
  const caption = languageCaption(line.lang);
  if (kind === 'notice')
    return (
      <p className="phone-notice" role="status">
        {line.text}
      </p>
    );
  return (
    <div className={`phone-line ${KIND_CLASS[kind]} ${mine ? 'phone-line-mine' : ''}`}>
      <Flex gap="2" align="baseline" className="phone-line-head">
        <Text size="1" weight="medium">
          {line.speaker ?? (mine ? 'You' : line.fromName)}
        </Text>
        {sentByMe && (
          <Text
            size="1"
            color="gray"
            className="phone-npc-tag"
            title={`You, speaking as ${line.speaker}`}
          >
            you
          </Text>
        )}
        {whisper && (
          <Text size="1" color="violet">
            whisper to {mine ? (names.get(peer ?? '') ?? 'someone') : 'you'}
          </Text>
        )}
        {kind === 'ooc' && (
          <>
            <span className="phone-ooc-tag" aria-hidden="true">
              OOC
            </span>
            <VisuallyHidden>out of character</VisuallyHidden>
          </>
        )}
        <Text size="1" color="gray">
          {lineTime(line.at, now)}
        </Text>
      </Flex>
      <div
        className="phone-bubble"
        style={kind === 'say' ? languageStyle(line.lang, switches) : undefined}
      >
        {kind === 'do' && <Icon name={actionIconName(line.text)} size={14} />} {lineText(line)}
      </div>
      {caption && (
        <Text size="1" color="gray" className="phone-line-caption">
          {caption}
        </Text>
      )}
      {line.card && <WhisperHandoutCard campaignId={campaignId} card={line.card} />}
    </div>
  );
}
