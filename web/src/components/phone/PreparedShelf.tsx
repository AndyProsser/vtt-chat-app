import { Callout, Card, Flex, Heading, Text, TextField } from '@radix-ui/themes';
import { useState } from 'react';

import { useLoad } from '../../hooks/useLoad.js';
import { ApiError } from '../../lib/api.js';
import { dropPrepared, lootShelf, removeLoot } from '../../lib/phone/phoneApi.js';
import { usePhoneStore } from '../../lib/phone/phoneStore.js';
import type { LootItem } from '../../types/phone.js';
import { IconTool } from './IconTool.js';

const nameOf = (i: LootItem) =>
  i.kind === 'coin'
    ? `${i.quantity} ${i.name}`
    : i.quantity > 1
      ? `${i.name} ×${i.quantity}`
      : i.name;

/**
 * The DM's prepared loot (protocol 7): ready to drop, invisible to every player until it is. A custom item's name
 * and text can be reworded as it drops; an SRD item's come from the SRD. Shows nothing when the shelf is empty.
 */
export function PreparedShelf({ campaignId }: { campaignId: string }) {
  const rev = usePhoneStore((s) => s.lootRev);
  const [looks, setLooks] = useState(0);
  const { data } = useLoad(() => lootShelf(campaignId), `${campaignId}:${rev}:${looks}`);
  const [editing, setEditing] = useState<{ id: string; name: string; description: string }>();
  const [problem, setProblem] = useState<string>();
  if (!data || data.length === 0) return null;

  async function run(call: () => Promise<unknown>) {
    setProblem(undefined);
    try {
      await call();
      setEditing(undefined);
      setLooks((n) => n + 1);
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : 'That did not work. Try again.');
    }
  }

  return (
    <Flex direction="column" gap="2" aria-label="Prepared loot" role="region">
      <Heading size="2" color="gray">
        Prepared ({data.length})
      </Heading>
      {problem && (
        <Callout.Root color="red">
          <Callout.Text>{problem}</Callout.Text>
        </Callout.Root>
      )}
      {data.map((item) => {
        const edit = editing?.id === item.id ? editing : undefined;
        return (
          <Card key={item.id} size="2">
            <Flex direction="column" gap="2">
              <Flex gap="2" align="center" justify="between">
                <Text weight="medium">{nameOf(item)}</Text>
                <Flex gap="2" align="center" style={{ flex: 'none' }}>
                  {item.kind === 'item' && !item.srdId && (
                    <IconTool
                      small
                      label={`Edit ${item.name}`}
                      icon="pencil"
                      pressed={edit !== undefined}
                      onClick={() =>
                        setEditing(
                          edit
                            ? undefined
                            : { id: item.id, name: item.name, description: item.description },
                        )
                      }
                    />
                  )}
                  <IconTool
                    small
                    label={`Drop ${item.name}`}
                    icon="send"
                    onClick={() =>
                      void run(() =>
                        dropPrepared(
                          campaignId,
                          item.id,
                          edit ? { name: edit.name, description: edit.description } : {},
                        ),
                      )
                    }
                  />
                  <IconTool
                    small
                    danger
                    label={`Remove ${item.name} from the shelf`}
                    icon="trash"
                    onClick={() => void run(() => removeLoot(campaignId, item.id))}
                  />
                </Flex>
              </Flex>
              {!edit && item.description && (
                <Text size="2" color="gray">
                  {item.description}
                </Text>
              )}
              {edit && (
                <Flex direction="column" gap="2">
                  <TextField.Root
                    aria-label="Name"
                    value={edit.name}
                    maxLength={200}
                    onChange={(e) => setEditing({ ...edit, name: e.target.value })}
                  />
                  <TextField.Root
                    aria-label="Description"
                    value={edit.description}
                    maxLength={2000}
                    onChange={(e) => setEditing({ ...edit, description: e.target.value })}
                  />
                </Flex>
              )}
            </Flex>
          </Card>
        );
      })}
    </Flex>
  );
}
