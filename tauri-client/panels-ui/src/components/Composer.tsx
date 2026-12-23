import { TextArea } from '@radix-ui/themes';
import {
  CHAT_TEXT_MAX,
  composerKeyAction,
  insertNewline,
  looksLikeTypo,
  parseComposerInput,
  type ChatContext,
  type ChatSuggestion,
} from '@vtt-chat-app/shared';
import { X } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';

import { SERVER_DOWN_TEXT } from '../consts/server.js';
import { useServerStore } from '../lib/serverStore.js';
import { nextUpcoming, planSend } from '../lib/chatSend.js';
import { showPanel } from '../lib/panelHost.js';
import { requestInventoryTab } from '../lib/inventoryRequest.js';
import { useActiveScene } from '../hooks/useActiveScene.js';
import { useAsideOn } from '../hooks/useAsideOn.js';
import { useVoiceCatalog } from '../hooks/useVoiceCatalog.js';
import { useVoiceEffect } from '../hooks/useVoiceEffect.js';
import {
  composerSuggestions,
  LOCAL,
  RUNS_BARE,
  type ComposerSuggestion,
} from '../lib/composerSuggest.js';
import { useRecallState } from '../hooks/useRecallState.js';
import { useServerFeatures } from '../hooks/useServerFeatures.js';
import { requestNotesHeading } from '../lib/notesRequest.js';
import { usePanelHost } from '../lib/panelHost.js';
import { requestRecallQuery } from '../lib/recallRequest.js';
import { onShelf, resolveLootCommand, type ShelfItem } from '../lib/lootCommand.js';
import { forgetNpc, loadNpcNames, rememberNpc, withPeopleMet } from '../lib/npcNames.js';
import { useAccount } from '../hooks/useAccount.js';
import { parseCommand, type Role } from '../lib/commands.js';
import {
  accountErrorMessage,
  campaignApi,
  chatSend,
  panelOpen,
  syncCommand,
  voiceEffectSet,
} from '../lib/tauriBridge.js';
import { useTableStore } from '../lib/tableStore.js';
import type { RsvpStatus, SessionView } from '../types/index.js';

/** Commands the shared table does not know: they act on this app, not on chat. */
const isLocal = (text: string) => LOCAL.includes(text.trim().split(/\s+/)[0]!.toLowerCase());

/** The message box: `/` autocomplete, kinds (say, do, ooc), whispers and quick messages. Errors show here. */
export function Composer({ selfId, role }: { selfId: string | null; role: Role }) {
  const members = useTableStore((s) => s.members);
  const voices = useVoiceCatalog()?.characters.map((v) => v.name);
  const { current: voice } = useVoiceEffect();
  const scene = useActiveScene();
  const aside = useAsideOn();
  const recallState = useRecallState();
  const hasRecall =
    useServerFeatures().ai && (recallState === 'ready' || recallState === 'learning');
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const [note, setNote] = useState<string>();
  // A confirmation that needs no answer: it floats over the chat and takes itself away.
  const [toast, setToast] = useState<string>();
  useEffect(() => {
    if (toast === undefined) return;
    const timer = setTimeout(() => setToast(undefined), 3000);
    return () => clearTimeout(timer);
  }, [toast]);
  const [armed, setArmed] = useState<string>();
  const [pick, setPick] = useState(0);
  const [dismissed, setDismissed] = useState<string>();
  // What is still on the table, for /take and /stash: read when one of them is being typed.
  const [available, setAvailable] = useState<{ id: string; name: string; quantity?: number }[]>([]);
  // The DM's shelf of prepared loot, for /loot drop: read when one of /loot's forms is being typed.
  const [shelf, setShelf] = useState<ShelfItem[]>([]);
  const wantsShelf = role === 'dm' && /^\/loot\s/i.test(text);
  useEffect(() => {
    if (!wantsShelf) return;
    let cancelled = false;
    campaignApi<{ loot: (ShelfItem & { droppedAt?: number | null })[] }>('GET', 'loot').then(
      (d) => !cancelled && setShelf(onShelf(d.loot)),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [wantsShelf]);
  // The DM's scenes, for /scene: read when it is being typed.
  const [scenes, setScenes] = useState<{ id: string; name: string }[]>([]);
  const wantsScenes = role === 'dm' && /^\/scene(\s|$)/i.test(text);
  useEffect(() => {
    if (!wantsScenes) return;
    let cancelled = false;
    campaignApi<{ scenes?: { id: string; name: string }[] }>('GET', 'soundboard/library').then(
      (d) => !cancelled && setScenes(d.scenes ?? []),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [wantsScenes]);
  const wantsLoot = /^\/(take|stash)(\s|$)/i.test(text);
  useEffect(() => {
    if (!wantsLoot) return;
    let cancelled = false;
    campaignApi<{
      loot: {
        id: string;
        name: string;
        quantity?: number;
        claimedBy?: string | null;
        droppedAt?: number | null;
      }[];
    }>('GET', 'loot').then(
      (d) => !cancelled && setAvailable(d.loot.filter((i) => !i.claimedBy && i.droppedAt !== null)),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [wantsLoot]);

  const ctx = useMemo<ChatContext>(
    () => ({
      selfId: selfId ?? '',
      members: members.map((m) => ({
        id: m.userId,
        name: m.displayName,
        characterName: m.character?.name ?? null,
        role: m.role,
      })),
      loot: available,
    }),
    [members, selfId, available],
  );
  // The NPCs this DM has spoken as at this table, on this computer (Outlook-style: the ones used come back first).
  const campaignId = useAccount().status?.campaignId ?? null;
  const [npcNames, setNpcNames] = useState(() => (campaignId ? loadNpcNames(campaignId) : []));
  useEffect(() => setNpcNames(campaignId ? loadNpcNames(campaignId) : []), [campaignId]);
  // The people the campaign's memory has met (DM only: the glossary is theirs), offered after the ones spoken as.
  const [peopleMet, setPeopleMet] = useState<string[]>([]);
  useEffect(() => {
    setPeopleMet([]);
    if (role !== 'dm' || !campaignId) return;
    let live = true;
    campaignApi<{ terms: { term: string; kind: string; status: string }[] }>('GET', 'gm/glossary')
      .then(({ terms }) => {
        if (live)
          setPeopleMet(
            terms.filter((t) => t.kind === 'person' && t.status === 'approved').map((t) => t.term),
          );
      })
      .catch(() => undefined); // an older server, or offline: the remembered names still work
    return () => {
      live = false;
    };
  }, [role, campaignId]);
  const offered = useMemo(() => withPeopleMet(npcNames, peopleMet), [npcNames, peopleMet]);
  const items = useMemo<ComposerSuggestion[]>(
    () =>
      composerSuggestions(
        text,
        ctx,
        role,
        voices ?? [],
        offered,
        shelf,
        hasRecall ? [] : ['/recall'],
        { voices: voices ?? [], voice, scenes, scene },
      ),
    [text, ctx, role, voices, offered, shelf, hasRecall, voice, scenes, scene],
  );
  const open = items.length > 0 && dismissed !== text;
  const active = Math.min(pick, Math.max(items.length - 1, 0));
  const self = members.find((m) => m.userId === selfId);
  const selfName = self?.character?.name ?? self?.displayName ?? 'Someone';

  const choose = (item: ComposerSuggestion) => {
    setPick(0);
    if (item.run) return void send(item.insert);
    setText(item.insert);
  };

  /** `/voice`, `/scene` and `/sounds stop`: what the sound drawer's controls do. */
  async function runSound(
    parsed:
      | { kind: 'voice'; name: string }
      | { kind: 'scene'; name: string | null }
      | { kind: 'sounds-stop' },
  ): Promise<boolean> {
    const off = 'Effects are off during a private talk.';
    if (parsed.kind === 'voice') {
      if (aside && parsed.name !== 'normal') return (setError(off), false);
      await voiceEffectSet(parsed.name);
    } else if (parsed.kind === 'sounds-stop') {
      await syncCommand('sound.stop', {});
      await syncCommand('scene.stop', {});
      await voiceEffectSet('normal');
    } else if (parsed.name === null) {
      if (scene) await syncCommand('scene.stop', {});
      else setToast('No scene is playing.');
    } else {
      if (aside) return (setError(off), false);
      const wanted = parsed.name.toLowerCase();
      const found = scenes.find((s) => s.name.toLowerCase() === wanted);
      if (!found) return (setError(`No scene called “${parsed.name}”.`), false);
      await syncCommand('scene.start', { sceneId: found.id });
    }
    return true;
  }

  async function rsvpNext(status: RsvpStatus) {
    const { sessions } = await campaignApi<{ sessions: SessionView[] }>('GET', 'sessions');
    const next = nextUpcoming(sessions, Date.now());
    if (next) await campaignApi('PUT', `sessions/${next.session.id}/rsvp`, { status });
  }

  async function send(line = text) {
    if (line.trim() === '') return;
    setError(undefined);
    setNote(undefined);
    if (useServerStore.getState().down && !isLocal(line)) return setError(SERVER_DOWN_TEXT.send);
    try {
      if (isLocal(line)) {
        const parsed = parseCommand(line, { role, selfId, selfName, members, voices });
        if (parsed.kind === 'error') return setError(parsed.message);
        // A DM-only form typed by a player: nothing is sent and nothing is shown.
        if (parsed.kind === 'none') return setText('');
        if (parsed.kind === 'loot') {
          const todo = resolveLootCommand(parsed.command, shelf);
          if (todo.do === 'error') return setError(todo.message);
          if (todo.do === 'dropPrepared') await campaignApi('POST', `loot/${todo.id}/drop`, {});
          else
            await campaignApi('POST', todo.do === 'prepare' ? 'loot/prepared' : 'loot', todo.body);
          setToast(
            todo.do === 'prepare' ? 'Prepared. It is on your shelf in the Loot panel.' : 'Dropped.',
          );
          setText('');
          return;
        }
        // Help is always its own window; the inventory drops down (or pops out, by preference).
        if (parsed.kind === 'open') {
          if (parsed.target === 'help') void panelOpen('help').catch(console.error);
          else if (parsed.target === 'map') await panelOpen('map');
          else if (parsed.target === 'sounds') usePanelHost.getState().setEffectsOpen(true);
          else {
            // `/campaign` is for the DM's notes and glossary, so the screen opens on Notes.
            if (parsed.target === 'campaign') requestNotesHeading('');
            showPanel(parsed.target);
          }
        } else if (parsed.kind === 'recall') {
          if (!hasRecall) return setError('Recall isn’t on for this table.');
          if (parsed.query) requestRecallQuery(parsed.query);
          await panelOpen('recall');
        } else if (
          parsed.kind === 'voice' ||
          parsed.kind === 'scene' ||
          parsed.kind === 'sounds-stop'
        ) {
          if (!(await runSound(parsed))) return;
        }
        setText('');
        return;
      }
      const parsed = parseComposerInput(text, ctx);
      if (parsed.type === 'error') return setError(parsed.message);
      if (parsed.type === 'loot') {
        if (parsed.itemId) {
          await campaignApi('POST', `loot/${parsed.itemId}/claim`, {
            for: parsed.action === 'take' ? 'self' : 'party',
          });
        } else {
          requestInventoryTab('available');
          showPanel('inventory');
        }
        setText('');
        return;
      }
      if (parsed.type === 'send' && looksLikeTypo(text) && armed !== text) {
        setArmed(text);
        return setError('No such command — press send again to post it as text');
      }
      const plan = planSend(parsed)!;
      if (plan.whisper) await chatSend(plan.whisper.text, plan.whisper.to);
      if (plan.chat)
        await chatSend(
          plan.chat.text,
          undefined,
          plan.chat.kind,
          plan.chat.lang,
          plan.chat.speaker,
        );
      // A character the DM spoke as is remembered, with the language, for the next time.
      if (plan.chat?.speaker && campaignId)
        setNpcNames(rememberNpc(campaignId, plan.chat.speaker, plan.chat.lang));
      setText('');
      setArmed(undefined);
      if (plan.rsvp) {
        // The line is already posted; a failed RSVP is reported, not retried.
        await rsvpNext(plan.rsvp).catch((e) =>
          setNote(`Posted, but your RSVP was not changed: ${accountErrorMessage(e)}`),
        );
      }
    } catch (e) {
      setError(accountErrorMessage(e));
    }
  }

  return (
    <form
      className="vtt-composer"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      {open && (
        <ul className="vtt-palette" role="listbox" id="vtt-composer-list" aria-label="Suggestions">
          {items.map((c, i) => (
            <Fragment key={c.insert}>
              {text === '/' && c.group && c.group !== items[i - 1]?.group && (
                <li role="presentation" className="vtt-palette-group">
                  {c.group}
                </li>
              )}
              <li
                id={`vtt-composer-opt-${i}`}
                role="option"
                aria-selected={i === active}
                className={
                  [
                    i === active ? 'vtt-palette-on' : '',
                    c.forget !== undefined ? 'vtt-palette-npc' : '',
                  ]
                    .filter(Boolean)
                    .join(' ') || undefined
                }
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(c);
                }}
              >
                <b>{c.label}</b> <span>{c.description}</span>
                {c.dmOnly && <em className="vtt-palette-dm">DM</em>}
                {c.forget !== undefined && campaignId && (
                  <button
                    type="button"
                    className="vtt-palette-forget"
                    aria-label={`Forget ${c.forget}`}
                    title={`Forget ${c.forget}`}
                    // Pressing the X must not also pick the name.
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setNpcNames(forgetNpc(campaignId, c.forget!));
                    }}
                  >
                    <X size={12} aria-hidden />
                  </button>
                )}
              </li>
            </Fragment>
          ))}
        </ul>
      )}
      {error && (
        <div className="vtt-composer-error" role="alert">
          {error}
        </div>
      )}
      {note && <div className="vtt-composer-note">{note}</div>}
      {toast && (
        <div className="vtt-composer-toast" role="status">
          {toast}
        </div>
      )}
      <TextArea
        spellCheck
        size="2"
        rows={2}
        resize="none"
        className="vtt-compose-area"
        aria-label="Message"
        role="combobox"
        aria-expanded={open}
        aria-controls="vtt-composer-list"
        aria-autocomplete="list"
        aria-activedescendant={open ? `vtt-composer-opt-${active}` : undefined}
        placeholder="Message the table…  (/ for commands, Ctrl+Enter for a new line)"
        value={text}
        maxLength={CHAT_TEXT_MAX}
        onChange={(e) => {
          setText(e.target.value);
          setPick(0);
          setError(undefined);
        }}
        onKeyDown={(e) => {
          if (open) {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setPick((active + 1) % items.length);
              return;
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setPick((active - 1 + items.length) % items.length);
              return;
            }
            // A command that opens something is whole by itself: Enter runs it, Tab (or an arrow first) picks from the list.
            const runsAsTyped = RUNS_BARE.includes(text) && items[active]!.insert === `${text} `;
            if (
              e.key === 'Tab' ||
              (e.key === 'Enter' && !runsAsTyped && items[active]!.insert !== text)
            ) {
              e.preventDefault();
              choose(items[active]!);
              return;
            }
            // Shift+Delete forgets the highlighted remembered name, as in an address list.
            if (
              e.key === 'Delete' &&
              e.shiftKey &&
              items[active]?.forget !== undefined &&
              campaignId
            ) {
              e.preventDefault();
              setNpcNames(forgetNpc(campaignId, items[active]!.forget!));
              return;
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              setDismissed(text);
              return;
            }
          }
          // Enter sends; Ctrl or Cmd+Enter is a new line (a text area does not make one by itself); Shift+Enter
          // already is. Enter that confirms an input-method composition is left alone.
          const action = composerKeyAction(e.nativeEvent, false);
          if (action === 'send') {
            e.preventDefault();
            void send();
          } else if (action === 'newline') {
            e.preventDefault();
            const box = e.currentTarget;
            const next = insertNewline(text, box.selectionStart, box.selectionEnd);
            setText(next.value);
            requestAnimationFrame(() => box.setSelectionRange(next.caret, next.caret));
          }
        }}
      />
    </form>
  );
}
