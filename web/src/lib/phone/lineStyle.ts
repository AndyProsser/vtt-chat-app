import { CHAT_LANGUAGES, type ChatLineKind } from '@vtt-chat-app/shared';
import { languageTextStyle, type LanguageSwitches } from '@vtt-chat-app/ui-kit';
import type { CSSProperties } from 'react';

import type { ChatLine } from '../../types/phone.js';

/** The line's kind (a whisper is always styled as itself, never by kind). */
export const lineKind = (line: Pick<ChatLine, 'kind' | 'toId'>): ChatLineKind | 'whisper' =>
  line.toId !== null ? 'whisper' : (line.kind ?? 'chat');

export const KIND_CLASS: Record<ChatLineKind | 'whisper', string> = {
  notice: 'phone-line-notice',
  chat: 'phone-line-chat',
  say: 'phone-line-say',
  do: 'phone-line-do',
  ooc: 'phone-line-ooc',
  whisper: 'phone-line-whisper',
};

const language = (key: string | undefined) => CHAT_LANGUAGES.find((l) => l.key === key);

/** The inline style for a say line's language (the same table as the desktop app, from ui-kit); none for no or an unknown language. */
export const languageStyle = (
  key: string | undefined,
  switches?: LanguageSwitches,
): CSSProperties | undefined => languageTextStyle(key, switches);

/** "in Elvish": the caption under a language line (real text, so assistive tech reads it). */
export const languageCaption = (key: string | undefined): string | undefined => {
  const l = language(key);
  return l ? `in ${l.name}` : undefined;
};

/** Whether a line is the viewer's own (right-hand side). A character's line (`/npc`) never is: it is the character speaking. */
export const isMine = (line: Pick<ChatLine, 'fromId' | 'speaker'>, userId: string): boolean =>
  line.speaker === undefined && line.fromId === userId;

/** Who a line is from, as the table reads it: the character when a DM spoke as one (`/npc`), else the sender. */
export const lineName = (line: Pick<ChatLine, 'fromName' | 'speaker'>): string =>
  line.speaker ?? line.fromName;

/** What a line shows as its text: a `do` line reads as a stage direction, a `say` line is quoted. */
export function lineText(line: Pick<ChatLine, 'kind' | 'text' | 'fromName' | 'speaker'>): string {
  if (line.kind === 'do') return `${lineName(line)} ${line.text}`; // the bubble draws the action icon before it
  if (line.kind === 'say') return `“${line.text}”`;
  return line.text;
}
