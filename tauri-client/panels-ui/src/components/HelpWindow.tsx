import { Button, SegmentedControl } from '@radix-ui/themes';
import { GuideMarkdown, type GuideId } from '@vtt-chat-app/ui-kit';
import { useCallback, useEffect, useState } from 'react';
import remarkGfm from 'remark-gfm';

import { useAccount } from '../hooks/useAccount.js';
import { useTableFeed } from '../hooks/useTableFeed.js';
import { isDm } from '../lib/tableModel.js';
import { useTableStore } from '../lib/tableStore.js';
import { helpFetch, openExternalLink, type HelpResult } from '../lib/tauriBridge.js';

const PLUGINS = [remarkGfm];
type DesktopGuide = 'player' | 'dm' | 'install';

/**
 * The help guide (0.7.2): the page for your role, with a switch for the DM to read the player's page (to guide someone).
 * The Markdown comes from your server (so it matches its version) and is drawn here; if the server cannot be reached the
 * last copy downloaded is shown and says so. An older server has no guides, and the window says that plainly.
 */
export function HelpWindow() {
  useTableFeed(true);
  const { status } = useAccount();
  const members = useTableStore((s) => s.members);
  const dm = isDm(members, status?.userId ?? null);
  const [picked, setPicked] = useState<DesktopGuide | undefined>();
  const guide: DesktopGuide = picked ?? (dm ? 'dm' : 'player');
  const [result, setResult] = useState<HelpResult | undefined>();
  const [anchor, setAnchor] = useState<string | undefined>();

  const load = useCallback(() => {
    let live = true;
    setResult(undefined);
    helpFetch(guide).then(
      (r) => live && setResult(r),
      () => live && setResult({ state: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [guide]);
  useEffect(load, [load]);

  useEffect(() => {
    if (result?.state !== 'ready') return;
    if (anchor) document.getElementById(anchor)?.scrollIntoView({ block: 'start' });
    else window.scrollTo({ top: 0 });
  }, [result, anchor]);

  const open = (to: GuideId, section?: string) => {
    // The Operator guide is read in a browser, from the address `vtt-admin` prints; the desktop shows the others.
    if (to === 'operator') return;
    setAnchor(section);
    setPicked(to);
  };

  return (
    <div className="vtt-settings vtt-panel-pad">
      <SegmentedControl.Root
        value={guide}
        onValueChange={(v) => open(v as DesktopGuide)}
        aria-label="Guide"
        style={{ marginBottom: 12 }}
      >
        {dm && <SegmentedControl.Item value="dm">DM guide</SegmentedControl.Item>}
        <SegmentedControl.Item value="player">Player guide</SegmentedControl.Item>
        <SegmentedControl.Item value="install">Install guide</SegmentedControl.Item>
      </SegmentedControl.Root>
      {result === undefined && <span className="vtt-muted">Loading the guide…</span>}
      {result?.state === 'missing' && (
        <div className="vtt-warning" role="status">
          This server has no help guides yet. They arrive when it is updated; ask whoever runs it.
        </div>
      )}
      {result?.state === 'failed' && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          The guide could not be loaded: no connection to the server, and no earlier copy.{' '}
          <Button size="1" variant="soft" onClick={load}>
            Try again
          </Button>
        </div>
      )}
      {result?.state === 'ready' && (
        <>
          {result.fromCache && (
            <div className="vtt-warning" role="status" style={{ marginBottom: 12 }}>
              The server could not be reached, so this is the copy downloaded earlier.
            </div>
          )}
          <GuideMarkdown
            text={result.text}
            remarkPlugins={PLUGINS}
            imageSrc={(path) => result.images[path]}
            onOpenGuide={open}
            onOpenExternal={(href) => void openExternalLink(href).catch(console.error)}
          />
        </>
      )}
    </div>
  );
}
