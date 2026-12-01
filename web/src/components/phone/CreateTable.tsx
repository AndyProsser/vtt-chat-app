import { Button, Flex, Text, TextField } from '@radix-ui/themes';
import { useState } from 'react';

import { tableProblem } from '../../lib/phone/tableErrors.js';
import { createCampaign } from '../../lib/phone/phoneApi.js';

/** Start a table: you become its DM. A blank name cannot be sent. */
export function CreateTable({ onDone }: { onDone: (id: string, name: string) => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  return (
    <form
      className="phone-switch-form"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError(undefined);
        createCampaign(name)
          .then((made) => onDone(made.id, name.trim()))
          .catch((err) => setError(tableProblem(err, 'Could not create the table. Try again.')))
          .finally(() => setBusy(false));
      }}
    >
      <Flex gap="2">
        <TextField.Root
          size="3"
          style={{ flex: 1 }}
          aria-label="Name of the new table"
          placeholder="Name it (you will be its DM)"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button size="3" type="submit" loading={busy} disabled={name.trim() === ''}>
          Create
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
