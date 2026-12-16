import { Button, Flex, Text, TextArea } from '@radix-ui/themes';
import {
  CHAT_TEXT_MAX,
  composerKeyAction,
  insertNewline,
  looksLikeTypo,
  parseComposerInput,
  suggest,
} from '@vtt-chat-app/shared';
import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';

import {
  chatContext,
  composerPlaceholder,
  NARROW_COMPOSER_PX,
  nextUpcomingSession,
  planSend,
  TYPO_WARNING,
  visibleSuggestions,
} from '../../lib/phone/compose.js';
import { useNarrow } from '../../hooks/useNarrow.js';
import { answerRsvp, lootDo, lootItems, sessions } from '../../lib/phone/phoneApi.js';
import { usePhoneStore } from '../../lib/phone/phoneStore.js';
import type { SayOptions } from '../../lib/phone/socket.js';
import type { Member } from '../../types/phone.js';

/**
 * The box under the chat. A leading "/" opens a list of commands (see CHAT-COMMANDS.md); whispers are typed
 * as /tell, /w or /dm. The text is kept if the line did not go out.
 */
export function Composer({
  campaignId,
  selfId,
  members,
  say,
}: {
  campaignId: string;
  selfId: string;
  /** Everyone at the table, you included. */
  members: Member[];
  say: (text: string, o?: SayOptions) => boolean;
}) {
  const [text, setText] = useState('');
  const narrow = useNarrow(NARROW_COMPOSER_PX);
  const [failed, setFailed] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [note, setNote] = useState<string>();
  const [armed, setArmed] = useState<string>();
  const [active, setActive] = useState(0);
  const [closedFor, setClosedFor] = useState<string>();
  const input = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const serverError = usePhoneStore((s) => s.chatError);

  // What is still on the table, for /take and /stash: read when one of them is being typed.
  const [available, setAvailable] = useState<{ id: string; name: string; quantity: number }[]>([]);
  const wantsLoot = /^\/(take|stash)(\s|$)/i.test(text);
  useEffect(() => {
    if (!wantsLoot) return;
    let cancelled = false;
    lootItems(campaignId).then(
      (all) => !cancelled && setAvailable(all.filter((i) => !i.claimedBy)),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [wantsLoot, campaignId]);
  const ctx = useMemo(() => chatContext(selfId, members, available), [selfId, members, available]);
  const items = useMemo(() => visibleSuggestions(suggest(text, ctx), text), [text, ctx]);
  const open = items.length > 0 && closedFor !== text;
  const optionId = (i: number) => `${listId}-${i}`;
  const shown = problem ?? (armed === text ? TYPO_WARNING : undefined) ?? serverError;

  function edit(next: string) {
    setText(next);
    setActive(0);
    setClosedFor(undefined);
    setFailed(false);
    setProblem(undefined);
    setNote(undefined);
    setArmed(undefined);
    usePhoneStore.getState().clearChatError();
  }

  function pick(i: number) {
    const item = items[i];
    if (!item) return;
    edit(item.insert);
    input.current?.focus();
  }

  async function setRsvp(status: 'late' | 'no') {
    try {
      const next = nextUpcomingSession(await sessions(campaignId), Date.now());
      if (next) await answerRsvp(campaignId, next.session.id, status);
    } catch {
      setNote('Posted, but your RSVP for the next session could not be saved.');
    }
  }

  function send() {
    const body = text.trim();
    if (body === '') return;
    const parsed = parseComposerInput(body, ctx);
    if (parsed.type === 'error') {
      setProblem(parsed.message);
      return;
    }
    if (parsed.type === 'help') {
      // The guide for your role, in its own tab so the chat stays as it is.
      window.open(`/help?role=${parsed.role}`, '_blank', 'noopener');
      edit('');
      return;
    }
    if (parsed.type === 'loot') {
      if (!parsed.itemId) {
        usePhoneStore.getState().setTab('inventory');
        edit('');
        return;
      }
      lootDo(campaignId, parsed.itemId, {
        path: 'claim',
        body: { for: parsed.action === 'take' ? 'self' : 'party' },
      }).then(
        () => edit(''),
        () => setProblem('That did not work. Try again.'),
      );
      return;
    }
    // A slash that is probably a slip: warn once, and post it as text on the second send.
    if (parsed.type === 'send' && parsed.kind === 'chat' && armed !== text && looksLikeTypo(body)) {
      setArmed(text);
      return;
    }
    const plan = planSend(parsed);
    if (!plan) return;
    const sent = say(plan.text, plan.say);
    setFailed(!sent);
    if (!sent) return;
    edit('');
    if (plan.rsvp) void setRsvp(plan.rsvp);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : items.length - 1;
        setActive((active + step) % items.length);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.shiftKey)) {
        e.preventDefault();
        pick(active);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setClosedFor(text);
        return;
      }
    }
    // Enter sends; Ctrl or Cmd+Enter is a new line (a browser does not make one by itself); Shift+Enter already is.
    const action = composerKeyAction(e.nativeEvent, window.matchMedia('(pointer: coarse)').matches);
    if (action === 'send') {
      e.preventDefault();
      send();
    } else if (action === 'newline') {
      e.preventDefault();
      const box = e.currentTarget;
      const next = insertNewline(text, box.selectionStart, box.selectionEnd);
      setText(next.value);
      requestAnimationFrame(() => box.setSelectionRange(next.caret, next.caret));
    }
  }

  return (
    <Flex direction="column" gap="2" className="phone-composer">
      <div className="phone-compose-wrap">
        {open && (
          <ul id={listId} role="listbox" aria-label="Suggestions" className="phone-suggest">
            {items.map((item, i) => (
              <Fragment key={item.insert}>
                {text === '/' && item.group && item.group !== items[i - 1]?.group && (
                  <li role="presentation" className="phone-suggest-group">
                    {item.group}
                  </li>
                )}
                <li
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === active}
                  className={`phone-suggest-item ${i === active ? 'is-active' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(i)}
                >
                  <span className="phone-suggest-label">{item.label}</span>
                  {item.dmOnly && <span className="phone-suggest-dm">DM</span>}
                  <span className="phone-suggest-desc">{item.description}</span>
                </li>
              </Fragment>
            ))}
          </ul>
        )}
        <Flex gap="2" align="end">
          <TextArea
            ref={input}
            id="phone-compose"
            aria-label="Message"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={open ? listId : undefined}
            aria-activedescendant={open ? optionId(active) : undefined}
            placeholder={composerPlaceholder(narrow)}
            size="3"
            rows={1}
            maxLength={CHAT_TEXT_MAX}
            value={text}
            onChange={(e) => edit(e.target.value)}
            onKeyDown={onKeyDown}
            style={{ flex: 1 }}
          />
          <Button size="3" disabled={text.trim() === ''} onClick={send}>
            Send
          </Button>
        </Flex>
      </div>
      {shown && (
        <Text size="1" color={armed === text && !problem ? 'amber' : 'red'} role="alert">
          {shown}
        </Text>
      )}
      {note && (
        <Text size="1" color="amber" role="status">
          {note}
        </Text>
      )}
      {failed && (
        <Text size="1" color="red" role="alert">
          Not connected, so that did not send. Your text is still here.
        </Text>
      )}
    </Flex>
  );
}
