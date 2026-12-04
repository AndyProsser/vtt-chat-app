import { Callout, Flex, RadioGroup, Switch, Text } from '@radix-ui/themes';
import { ACTIVITY_LEVELS, type ActivityLevel } from '@vtt-chat-app/shared';
import { useEffect, useState } from 'react';

import { digestSetting, providers } from '../../lib/phone/phoneApi.js';
import { usePhoneStore } from '../../lib/phone/phoneStore.js';

const LABELS: Record<ActivityLevel, { label: string; hint: string }> = {
  none: { label: 'None', hint: 'No counts or dots for other tables.' },
  own: { label: 'Whispers to me', hint: 'Count only whispers sent to you.' },
  default: { label: 'All chat', hint: 'Count every new line of chat.' },
};

/**
 * What the table list tells you about the tables you are not at (a quiet count, and a dot when a recording starts: never
 * a sound or a pop-up), and the optional weekly email of counts. The level lives in this browser; the email is the account's.
 */
export function NotificationsScreen() {
  const level = usePhoneStore((s) => s.level);
  const setLevel = usePhoneStore((s) => s.setLevel);
  const [digest, setDigest] = useState<{ available: boolean; enabled: boolean }>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    Promise.all([providers(), digestSetting()])
      .then(([p, me]) => {
        if (alive) setDigest({ available: p.mail === true, enabled: me.user.emailDigest === true });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  const turn = (enabled: boolean) => {
    setError(false);
    digestSetting(enabled).then(
      (me) => setDigest((d) => d && { ...d, enabled: me.user.emailDigest === true }),
      () => setError(true),
    );
  };
  return (
    <Flex direction="column" gap="4" className="phone-pad">
      <Flex direction="column" gap="2" role="group" aria-labelledby="phone-level-title">
        <Text id="phone-level-title" size="3" weight="medium">
          Other tables
        </Text>
        <Text size="2" color="gray">
          A quiet count beside each table for what you missed there, and a dot when a recording
          starts. Never a sound or a pop-up.
        </Text>
        <RadioGroup.Root value={level} onValueChange={(v) => setLevel(v as ActivityLevel)}>
          {ACTIVITY_LEVELS.map((l) => (
            <RadioGroup.Item key={l} value={l}>
              {LABELS[l].label} <Text color="gray">· {LABELS[l].hint}</Text>
            </RadioGroup.Item>
          ))}
        </RadioGroup.Root>
      </Flex>
      {digest?.available && (
        <Flex align="center" justify="between" gap="3">
          <Flex direction="column">
            <Text size="3" weight="medium" id="phone-digest-title">
              Weekly email
            </Text>
            <Text size="2" color="gray">
              Once a week, only when something is new: counts of chat, sessions and summaries on
              your tables. Never any text.
            </Text>
          </Flex>
          <Switch
            aria-labelledby="phone-digest-title"
            checked={digest.enabled}
            onCheckedChange={turn}
          />
        </Flex>
      )}
      {error && (
        <Callout.Root color="red" role="alert">
          <Callout.Text>Could not save that choice. Try again.</Callout.Text>
        </Callout.Root>
      )}
    </Flex>
  );
}
