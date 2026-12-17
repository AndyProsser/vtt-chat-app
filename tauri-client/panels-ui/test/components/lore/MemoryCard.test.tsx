// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { MemoryCard } from '../../../src/components/lore/MemoryCard.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('MemoryCard', () => {
  it('shows the quoted words as Markdown, not raw marks', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () =>
      root.render(
        <Theme>
          <MemoryCard
            item={{
              kind: 'memory',
              id: 'm1',
              outOfDate: false,
              sources: [{ id: 's1', title: 'Vault' }],
              entryId: null,
              entryKind: 'thread',
              name: 'The hunt',
              aliases: [],
              gist: '',
              excerpt: 'It *hunts*. It **thinks**.',
            }}
            onAccept={() => undefined}
            onDecline={() => undefined}
          />
        </Theme>,
      ),
    );
    expect(host.querySelector('blockquote em')?.textContent).toBe('hunts');
    expect(host.textContent).not.toContain('*');
    act(() => root.unmount());
    host.remove();
  });
});
