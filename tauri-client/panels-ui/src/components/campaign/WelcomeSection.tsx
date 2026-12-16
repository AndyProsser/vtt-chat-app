import { TextArea, TextField } from '@radix-ui/themes';
import { Check, FilePlus2, Send, Trash2, X } from 'lucide-react';
import { useState } from 'react';

import { WELCOME_NOTE_MAX } from '@vtt-chat-app/shared';

import { useCampaignQuery } from '../../hooks/useCampaignQuery.js';
import { accountErrorMessage, campaignApi } from '../../lib/tauriBridge.js';
import { ToolButton } from '../ToolButton.js';

interface WelcomeState {
  note: string;
  handout: { id: string; title: string; body: string | null } | null;
  /** Current players who have been welcomed. */
  sentTo: number;
  players: number;
}

const plural = (n: number) => `${n} player${n === 1 ? '' : 's'}`;

/**
 * The DM's welcome (protocol 7): the note every new player is whispered, and the handout its card opens. Saving the
 * note the first time sends it to everyone already at the table; later players get it as they join; edits send nothing,
 * and "Send again" is the one deliberate repeat.
 */
export function WelcomeSection() {
  const { data, reload } = useCampaignQuery<WelcomeState>('welcome', ['roster.update']);
  const [note, setNote] = useState<string>();
  const [writing, setWriting] = useState(false);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  if (!data) return error ? <span className="vtt-composer-error">{error}</span> : null;
  const current = note ?? data.note;
  const firstSave = data.note === '';
  const changed = current.trim() !== data.note;

  async function run(call: () => Promise<unknown>, after?: () => void) {
    setBusy(true);
    try {
      setError(undefined);
      await call();
      after?.();
      reload();
    } catch (e) {
      setError(accountErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="vtt-session">
      <div className="vtt-session-head">
        <b>The welcome</b>
      </div>
      <span className="vtt-muted">
        Each new player gets this as a private whisper from you, with the handout below as a card.
        Editing it sends nothing.
      </span>
      {error && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {error}
        </div>
      )}
      <TextArea
        aria-label="The welcome note"
        placeholder="A few words for someone joining the table…"
        maxLength={WELCOME_NOTE_MAX}
        value={current}
        onChange={(e) => setNote(e.target.value)}
      />
      {firstSave && (
        <span className="vtt-muted">
          {data.players === 0
            ? 'Nobody has joined yet: each player is welcomed as they join.'
            : `${plural(data.players)} will receive it when you save.`}{' '}
          Nothing is sent while the note is empty.
        </span>
      )}
      <span className="vtt-form-row">
        <ToolButton
          label={firstSave ? 'Save and send' : 'Save the note'}
          text={firstSave ? 'Save and send' : 'Save'}
          disabled={busy || current.trim() === '' || !changed}
          onClick={() =>
            void run(
              () => campaignApi('PUT', 'welcome', { note: current.trim() }),
              () => setNote(undefined),
            )
          }
        >
          <Check size={14} />
        </ToolButton>
        {!firstSave && (
          <ToolButton
            label="Send again to everyone"
            text="Send again"
            disabled={busy}
            onClick={() => void run(() => campaignApi('POST', 'welcome/send', {}))}
          >
            <Send size={14} />
          </ToolButton>
        )}
      </span>
      {!firstSave && (
        <span className="vtt-muted">
          Sent to {data.sentTo} of {plural(data.players)}
        </span>
      )}

      <div className="vtt-session-head">
        <b>The welcome handout</b>
        {data.handout && (
          <ToolButton label="Delete the welcome handout" onClick={() => setConfirming(true)}>
            <Trash2 size={14} />
          </ToolButton>
        )}
      </div>
      {data.handout ? (
        <span>{data.handout.title}</span>
      ) : (
        !writing && (
          <span className="vtt-form-row">
            <span className="vtt-muted">Optional: a note every player keeps pinned.</span>
            <ToolButton label="Write the welcome handout" onClick={() => setWriting(true)}>
              <FilePlus2 size={14} />
            </ToolButton>
          </span>
        )
      )}
      {confirming && (
        <div className="vtt-warning" role="alert">
          <span>
            Delete the welcome handout? Cards already whispered will say it is no longer available.
            You can write a new one, and it is sent to everyone.
          </span>
          <span className="vtt-form-row">
            <ToolButton
              label="Yes, delete it"
              danger
              text="Delete"
              onClick={() =>
                void run(
                  () => campaignApi('DELETE', `handouts/${data.handout?.id ?? ''}`),
                  () => setConfirming(false),
                )
              }
            >
              <Trash2 size={14} />
            </ToolButton>
            <ToolButton label="Keep it" onClick={() => setConfirming(false)}>
              <X size={14} />
            </ToolButton>
          </span>
        </div>
      )}
      {writing && !data.handout && (
        <>
          <TextField.Root
            size="1"
            aria-label="Handout title"
            placeholder="Title"
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
          />
          <TextArea
            aria-label="Handout text"
            placeholder="What every player should know (Markdown works)"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <span className="vtt-form-row">
            <ToolButton
              label="Make the welcome handout"
              text="Make it"
              disabled={busy || title.trim() === '' || text.trim() === ''}
              onClick={() =>
                void run(
                  () => campaignApi('POST', 'welcome/handout', { title: title.trim(), text }),
                  () => {
                    setWriting(false);
                    setTitle('');
                    setText('');
                  },
                )
              }
            >
              <Check size={14} />
            </ToolButton>
            <ToolButton label="Cancel" onClick={() => setWriting(false)}>
              <X size={14} />
            </ToolButton>
          </span>
        </>
      )}
    </section>
  );
}
