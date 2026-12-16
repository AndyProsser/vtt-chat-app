import { memo } from 'react';

import { actionIconName, Icon, useLanguageSwitches } from '@vtt-chat-app/ui-kit';

import { languageOf, languageStyle } from '../lib/chatStyle.js';
import { lineKind } from '../lib/commands.js';
import { Portrait } from './Portrait.js';
import { WhisperHandoutCard } from './WhisperHandoutCard.js';
import { avatarColor } from '../lib/avatarColor.js';
import { initials, memberAvatar } from '../lib/rail.js';
import type { ChatLine, Member } from '../types/index.js';

interface Props {
  line: ChatLine;
  members: Member[];
  selfId: string | null;
}

/** One chat line: avatar, name, text. Whispers and DM-private lines are coloured and also labelled. */
export const ChatMessage = memo(function ChatMessage({ line, members, selfId }: Props) {
  const switches = useLanguageSwitches();
  const kind = lineKind(line, members);
  const sender = members.find((m) => m.userId === line.from.userId);
  // A character's line (`/npc`) is the character speaking: it sits as another speaker's line, with the character's own
  // avatar, even for the DM who sent it (who gets a quiet "you" mark instead).
  const npc = line.speaker !== undefined;
  const mine = !npc && line.from.userId === selfId;
  const sentByMe = npc && line.from.userId === selfId;
  const fromDm = !npc && sender?.role === 'dm';
  // A character's line (`/npc`) is shown as the character to everyone; only the DM, who sent it, gets a quiet "you" mark.
  const name = line.speaker ?? (mine ? 'You' : line.from.name);
  const emote = line.text.startsWith('* ');
  // A whisper keeps its own look whatever its kind; only public lines are styled by kind.
  const style = kind === 'public' ? line.kind : 'chat';
  const language = style === 'say' ? languageOf(line.lang) : undefined;
  const label =
    kind === 'public'
      ? null
      : kind === 'dm-private'
        ? line.to?.userId === selfId
          ? 'DM → you only'
          : `DM → ${line.to?.name ?? ''}`
        : line.to?.userId === selfId
          ? 'whispers to you'
          : `whisper → ${line.to?.name ?? ''}`;
  return (
    <div className={mine ? 'vtt-msg vtt-msg-mine' : 'vtt-msg'}>
      <span
        className={
          npc
            ? 'vtt-av vtt-av-sm vtt-av-npc'
            : fromDm
              ? 'vtt-av vtt-av-sm vtt-av-dm'
              : 'vtt-av vtt-av-sm'
        }
        {...(npc ? { style: { background: avatarColor(line.speaker!) } } : {})}
      >
        {npc ? (
          initials(line.speaker!)
        ) : (
          <Portrait
            avatarUrl={sender ? memberAvatar(sender) : undefined}
            fallback={initials(line.from.name)}
            size={13}
          />
        )}
      </span>
      <div
        className={`vtt-bubble vtt-bubble-${kind}${style === 'chat' ? '' : ` vtt-kind-${style}`}${fromDm && kind === 'public' ? ' vtt-bubble-from-dm' : ''}${mine ? ' vtt-bubble-mine' : ''}`}
      >
        {style === 'do' ? (
          // No name here: the avatar already shows who, and an action line conventionally names
          // the character in its own text ("Aelwen writes: ...") — this used to say it twice.
          <div className="vtt-do-text">
            <Icon name={actionIconName(line.text)} size={13} />{' '}
            {line.speaker ? <b>{line.speaker}</b> : null} {line.text}
            {sentByMe && <span className="vtt-npc-tag">you</span>}
          </div>
        ) : (
          <>
            <div className="vtt-msg-meta">
              <b>{name}</b>
              {fromDm && !mine && !line.speaker && <span className="vtt-dm-tag">DM</span>}
              {sentByMe && (
                <span className="vtt-npc-tag" title={`You, speaking as ${line.speaker}`}>
                  you
                </span>
              )}
              {label && <span className="vtt-msg-label">{label}</span>}
              {style === 'ooc' && (
                <span className="vtt-ooc-tag" role="img" aria-label="out of character">
                  OOC
                </span>
              )}
            </div>
            {style === 'say' ? (
              <div className="vtt-say-text" style={languageStyle(line.lang, switches)}>
                {'\u201c'}
                {line.text}
                {'\u201d'}
              </div>
            ) : (
              <div className={emote ? 'vtt-emote' : undefined}>
                {emote ? line.text.slice(2) : line.text}
              </div>
            )}
            {language && <div className="vtt-lang-caption">in {language.name}</div>}
            {line.card && <WhisperHandoutCard card={line.card} />}
          </>
        )}
      </div>
    </div>
  );
});
