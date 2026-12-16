import { Pencil, Trash2, Upload, X } from 'lucide-react';
import { useState } from 'react';

import { accountErrorMessage, campaignApi } from '../lib/tauriBridge.js';
import type { LootItem } from '../types/index.js';
import { ItemIcon } from './ItemIcon.js';
import { ToolButton } from './ToolButton.js';

const label = (item: LootItem) =>
  item.kind === 'coin'
    ? `${item.quantity} ${item.name}`
    : item.quantity > 1
      ? `${item.name} ×${item.quantity}`
      : item.name;

/**
 * The DM's shelf: loot prepared ahead and not yet dropped. Players never see it; dropping one puts it on the table like
 * any other item. A custom item's name and text can be reworded as it drops (an SRD item's come from the SRD).
 */
export function PreparedLoot({ items, onChanged }: { items: LootItem[]; onChanged: () => void }) {
  const [editing, setEditing] = useState<{ id: string; name: string; description: string }>();
  const [problem, setProblem] = useState<string>();
  if (items.length === 0) return null;

  async function run(call: () => Promise<unknown>) {
    try {
      setProblem(undefined);
      await call();
      setEditing(undefined);
      onChanged();
    } catch (e) {
      setProblem(accountErrorMessage(e));
    }
  }

  return (
    <section className="vtt-prepared" aria-label="Prepared loot">
      <h3 className="vtt-head">Prepared ({items.length})</h3>
      {problem && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {problem}
        </div>
      )}
      {items.map((item) => {
        const edit = editing?.id === item.id ? editing : undefined;
        return (
          <div className="vtt-loot" key={item.id}>
            <div className="vtt-loot-row">
              <ItemIcon type={item.itemType} rarity={item.rarity} size={22} />
              <div className="vtt-loot-text" style={{ flex: 1 }}>
                <b>{label(item)}</b>
                {item.description && <span className="vtt-muted">{item.description}</span>}
              </div>
              <div className="vtt-drawer-row">
                {item.srdId === null && item.kind === 'item' && (
                  <ToolButton
                    label={`Edit ${item.name}`}
                    pressed={edit !== undefined}
                    onClick={() =>
                      setEditing(
                        edit
                          ? undefined
                          : { id: item.id, name: item.name, description: item.description },
                      )
                    }
                  >
                    {edit ? <X size={14} /> : <Pencil size={14} />}
                  </ToolButton>
                )}
                <ToolButton
                  label={`Drop ${item.name}`}
                  onClick={() =>
                    void run(() =>
                      campaignApi(
                        'POST',
                        `loot/${item.id}/drop`,
                        edit ? { name: edit.name, description: edit.description } : {},
                      ),
                    )
                  }
                >
                  <Upload size={14} />
                </ToolButton>
                <ToolButton
                  label={`Remove ${item.name} from the shelf`}
                  danger
                  onClick={() => void run(() => campaignApi('DELETE', `loot/${item.id}`))}
                >
                  <Trash2 size={14} />
                </ToolButton>
              </div>
            </div>
            {edit && (
              <div className="vtt-prepared-edit">
                <input
                  aria-label="Name"
                  value={edit.name}
                  maxLength={200}
                  onChange={(e) => setEditing({ ...edit, name: e.target.value })}
                />
                <input
                  aria-label="Description"
                  value={edit.description}
                  maxLength={2000}
                  onChange={(e) => setEditing({ ...edit, description: e.target.value })}
                />
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
