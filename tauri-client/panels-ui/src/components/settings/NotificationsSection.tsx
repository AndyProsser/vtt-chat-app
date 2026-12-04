import { Flex, Switch, Text } from '@radix-ui/themes';
import { ACTIVITY_LEVELS, type ActivityLevel } from '@vtt-chat-app/shared';
import { Select } from '@vtt-chat-app/ui-kit';
import { useEffect, useState } from 'react';

import {
  DEFAULT_NOTIFY_PREFS,
  minuteOf,
  type NotifyPrefs,
  timeOf,
  withQuiet,
  withoutQuiet,
} from '../../lib/notifyPrefs.js';
import { TIME_OPTIONS } from '../../lib/schedule.js';
import { useActivityStore } from '../../lib/activityStore.js';
import { accountDigest, notifyPrefsGet, notifyPrefsSet } from '../../lib/tauriBridge.js';
import { SectionHeading } from './SectionHeading.js';
import { SettingRow } from './SettingRow.js';

const KINDS: {
  key: 'chat' | 'whispers' | 'table' | 'sessions' | 'joinRequests' | 'joinDecisions';
  label: string;
  hint: string;
}[] = [
  {
    key: 'chat',
    label: 'Chat',
    hint: 'A dot on the tray icon when someone writes in the campaign chat. No pop-up.',
  },
  {
    key: 'whispers',
    label: 'Whispers',
    hint: 'A pop-up for a whisper, only while you are in voice and a recording is running.',
  },
  {
    key: 'table',
    label: 'Handouts and loot',
    hint: 'A dot (and a pop-up for a handout), only while you are in the game.',
  },
  {
    key: 'sessions',
    label: 'Sessions',
    hint: 'Reminders, schedule changes and “summary ready”, even when you are not in a game.',
  },
  {
    key: 'joinRequests',
    label: 'Join requests',
    hint: 'For a DM: a pop-up when someone asks to join your campaign.',
  },
  {
    key: 'joinDecisions',
    label: 'Answers to your requests',
    hint: 'A pop-up when a DM lets you in or turns you down.',
  },
];

const LEVEL_LABELS: Record<ActivityLevel, string> = {
  none: 'None',
  own: 'Whispers to me',
  default: 'All chat',
};

/** What to be told about while the window is closed, and when not to be disturbed. */
export function NotificationsSection() {
  const [prefs, setPrefs] = useState<NotifyPrefs>(DEFAULT_NOTIFY_PREFS);
  const [error, setError] = useState<string>();
  useEffect(() => {
    notifyPrefsGet().then(setPrefs, () => undefined);
  }, []);
  const change = (next: NotifyPrefs) => {
    setPrefs(next);
    setError(undefined);
    notifyPrefsSet(next).catch(() => setError('Could not save that choice.'));
  };
  const quiet = prefs.quiet;
  const level = useActivityStore((s) => s.level);
  const setLevel = useActivityStore((s) => s.setLevel);
  const [digest, setDigest] = useState<{ available: boolean; enabled: boolean }>();
  useEffect(() => {
    accountDigest().then(setDigest, () => undefined);
  }, []);
  return (
    <Flex direction="column" className="vtt-settings-section">
      <SectionHeading
        title="Notifications"
        hint="What to be told about while the window is closed, and when not to be disturbed."
      />
      <div className="vtt-set-card">
        {KINDS.map((k) => (
          <SettingRow key={k.key} label={k.label} hint={k.hint}>
            <Switch
              aria-label={k.label}
              checked={prefs[k.key]}
              onCheckedChange={(on) => change({ ...prefs, [k.key]: on })}
            />
          </SettingRow>
        ))}
        <SettingRow
          label="Other tables"
          hint="A quiet count beside each table in the switcher for what you missed there, and a dot when a recording starts. Never a sound or a pop-up."
        >
          <Select
            label="Other tables"
            value={level}
            onChange={(v) => setLevel(v as ActivityLevel)}
            width={140}
            options={ACTIVITY_LEVELS.map((l) => ({ value: l, label: LEVEL_LABELS[l] }))}
          />
        </SettingRow>
        {digest?.available && (
          <SettingRow
            label="Weekly email"
            hint="Once a week, only when something is new: counts of chat, sessions and summaries on your tables. Never any text."
          >
            <Switch
              aria-label="Weekly email"
              checked={digest.enabled}
              onCheckedChange={(on) =>
                accountDigest(on).then(setDigest, () => setError('Could not save that choice.'))
              }
            />
          </SettingRow>
        )}
        <SettingRow label="Quiet hours" hint="No pop-ups in this window. The tray dot still shows.">
          <Switch
            aria-label="Quiet hours"
            checked={quiet !== null}
            onCheckedChange={(on) => change(on ? withQuiet(prefs) : withoutQuiet(prefs))}
          />
        </SettingRow>
        {quiet && (
          <Flex align="center" gap="2" justify="end" className="vtt-card-note">
            <TimePick
              label="Quiet from"
              value={quiet.from}
              onChange={(from) => change({ ...prefs, quiet: { ...quiet, from } })}
            />
            <Text size="2">to</Text>
            <TimePick
              label="Quiet until"
              value={quiet.to}
              onChange={(to) => change({ ...prefs, quiet: { ...quiet, to } })}
            />
          </Flex>
        )}
      </div>
      {error && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {error}
        </div>
      )}
    </Flex>
  );
}

function TimePick({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (minute: number) => void;
}) {
  return (
    <Select
      label={label}
      value={timeOf(value)}
      onChange={(t) => onChange(minuteOf(t))}
      width={88}
      options={TIME_OPTIONS.map((t) => ({ value: t, label: t }))}
    />
  );
}
