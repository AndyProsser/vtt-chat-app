import { Button, Callout, Flex, Kbd, Spinner, Text } from '@radix-ui/themes';
import { ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';

import { useKeys } from '../../hooks/useKeys.js';
import { chordFromEvent } from '../../lib/keyCapture.js';
import { keysOpenSettings, keysReset, keysSet } from '../../lib/keysBridge.js';
import { ToolButton } from '../ToolButton.js';
import { SectionHeading } from './SectionHeading.js';
import { SettingRow } from './SettingRow.js';

/** The desktop gives no sign when its page is up, so the button stays busy for about as long as that takes. */
const OPENING_MS = 5000;

/** The hotkeys: changed here, or only shown where the desktop holds them (Wayland). */
export function HotkeysSection() {
  const view = useKeys();
  const [capturing, setCapturing] = useState<string>();
  const [error, setError] = useState<string>();
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    if (!opening) return;
    const done = window.setTimeout(() => setOpening(false), OPENING_MS);
    return () => window.clearTimeout(done);
  }, [opening]);

  const openSettings = () => {
    setError(undefined);
    setOpening(true);
    keysOpenSettings().catch((reason: unknown) => {
      setOpening(false);
      setError(String(reason));
    });
  };

  const apply = (change: Promise<unknown>) => {
    setError(undefined);
    change.catch((reason: unknown) => setError(String(reason)));
  };

  useEffect(() => {
    if (capturing === undefined) return;
    const onKey = (e: KeyboardEvent) => {
      // The press belongs to the field being set: not to the page, and Escape must not close the window.
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setCapturing(undefined);
        return;
      }
      const chord = chordFromEvent(e);
      if (chord === null) return;
      setCapturing(undefined);
      apply(keysSet(capturing, chord));
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [capturing]);

  if (!view) return null;
  const ours = view.source === 'app';
  return (
    <Flex direction="column" className="vtt-settings-section">
      <div className="vtt-page-head vtt-page-head-spaced">
        <SectionHeading
          title="Hotkeys"
          hint={
            ours
              ? 'These work from any window. Hold push to talk to speak while muted.'
              : 'Your desktop holds these keys: change them in the desktop’s settings. If another program already uses one, you won’t be told.'
          }
        />
        {view.canOpenSettings && (
          <div className="vtt-page-head-actions">
            <ToolButton label="Open settings" disabled={opening} onClick={openSettings}>
              {opening ? <Spinner size="1" /> : <ExternalLink size={14} />}
            </ToolButton>
          </div>
        )}
      </div>
      {view.unavailable && (
        <Callout.Root color="amber" size="1" role="alert">
          <Callout.Text>{view.unavailable}</Callout.Text>
        </Callout.Root>
      )}
      <div className="vtt-set-card">
        {view.actions.map((row) => (
          <SettingRow key={row.id} label={row.label} {...(row.problem && { hint: row.problem })}>
            <Flex gap="2" align="center">
              {capturing === row.id ? (
                <Text size="1" color="gray">
                  Press the keys (Esc to cancel)
                </Text>
              ) : row.key ? (
                <Kbd>{row.key}</Kbd>
              ) : (
                <Text size="1" color="gray">
                  Not set
                </Text>
              )}
              {ours && (
                <>
                  <Button
                    size="1"
                    variant="soft"
                    aria-label={`Change ${row.label}`}
                    onClick={() => {
                      setError(undefined);
                      setCapturing(row.id);
                    }}
                  >
                    Change
                  </Button>
                  <Button
                    size="1"
                    variant="ghost"
                    color="gray"
                    disabled={!row.key}
                    aria-label={`Clear ${row.label}`}
                    onClick={() => apply(keysSet(row.id, null))}
                  >
                    Clear
                  </Button>
                </>
              )}
            </Flex>
          </SettingRow>
        ))}
      </div>
      {ours && (
        <Flex justify="end">
          <Button size="1" variant="soft" color="gray" onClick={() => apply(keysReset())}>
            Reset to defaults
          </Button>
        </Flex>
      )}
      {error && (
        <Callout.Root color="red" size="1" role="alert">
          <Callout.Text>{error}</Callout.Text>
        </Callout.Root>
      )}
    </Flex>
  );
}
