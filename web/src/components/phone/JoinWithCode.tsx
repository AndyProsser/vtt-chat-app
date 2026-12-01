import { Button, Flex, Text, TextField } from '@radix-ui/themes';
import { useState } from 'react';

import { ApiError } from '../../lib/api.js';
import { joinWithCode } from '../../lib/phone/phoneApi.js';

/** Enter the invite code the DM sent. A wrong or rate-limited code says so and keeps what was typed. */
export function JoinWithCode({ onDone }: { onDone: (id: string) => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  return (
    <form
      className="phone-switch-form"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError(undefined);
        joinWithCode(code)
          .then((joined) => onDone(joined.id))
          .catch((err) =>
            setError(
              err instanceof ApiError ? err.message : 'Could not join with that code. Try again.',
            ),
          )
          .finally(() => setBusy(false));
      }}
    >
      <Flex gap="2">
        <TextField.Root
          size="3"
          style={{ flex: 1 }}
          aria-label="Invite code"
          placeholder="Invite code"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <Button size="3" type="submit" loading={busy} disabled={code.trim() === ''}>
          Join
        </Button>
      </Flex>
      {error && (
        <Text color="red" size="2" role="alert">
          {error}
        </Text>
      )}
    </form>
  );
}
