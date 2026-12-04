import { Callout, Card, Flex, Heading, SegmentedControl, Spinner, Text } from '@radix-ui/themes';
import {
  GUIDES,
  GuideContents,
  GuideMarkdown,
  guideImagePath,
  helpRole,
  type GuideId,
} from '@vtt-chat-app/ui-kit';
import { useEffect, useState } from 'react';
import remarkGfm from 'remark-gfm';

import { fetchGuide, type GuideResult } from '../lib/help.js';

const PLUGINS = [remarkGfm];

/**
 * The help guides (0.7.2), held by the server as Markdown so they match its version. `/help` shows the Player and DM
 * guides (the phone menu and `/help` in chat open it at your role); `/help/operator` is the Operator guide, with no
 * link anywhere: `vtt-admin` prints its address.
 */
export function HelpPage({ operator = false }: { operator?: boolean }) {
  const [guide, setGuide] = useState<GuideId>(
    operator
      ? 'operator'
      : window.location.pathname === '/help/install'
        ? 'install'
        : helpRole(window.location.search),
  );
  const [result, setResult] = useState<GuideResult | undefined>();
  const [anchor, setAnchor] = useState<string | undefined>(
    window.location.hash.slice(1) || undefined,
  );

  useEffect(() => {
    let live = true;
    setResult(undefined);
    void fetchGuide(guide).then((r) => live && setResult(r));
    return () => {
      live = false;
    };
  }, [guide]);

  // After a guide has drawn, go to the section that was asked for (a link into it), else the top.
  useEffect(() => {
    if (result?.state !== 'ready') return;
    if (anchor) document.getElementById(anchor)?.scrollIntoView({ block: 'start' });
    else window.scrollTo({ top: 0 });
  }, [result, anchor]);

  const open = (to: GuideId, section?: string) => {
    if (to === 'operator' || operator) {
      // The Operator guide is its own unlisted page; the others share the reader.
      window.location.href = to === 'operator' ? '/help/operator' : `/help?role=${to}`;
      return;
    }
    setAnchor(section);
    setGuide(to);
  };

  return (
    <Flex className="join-shell help-shell" direction="column" gap="4">
      <div className="ui-guide-bar">
        <Flex align="center" gap="3">
          {result?.state === 'ready' && (
            <GuideContents
              text={result.text}
              onJump={(id) => document.getElementById(id)?.scrollIntoView({ block: 'start' })}
            />
          )}
          <Heading size="6" as="h1">
            {operator ? 'Operator guide' : 'Help'}
          </Heading>
        </Flex>
        <Flex align="center" gap="3" wrap="wrap">
          {!operator && (
            <SegmentedControl.Root
              value={guide}
              onValueChange={(v) => open(v as GuideId)}
              aria-label="Guide"
            >
              {GUIDES.filter((g) => g.id !== 'operator').map((g) => (
                <SegmentedControl.Item key={g.id} value={g.id}>
                  {g.label}
                </SegmentedControl.Item>
              ))}
            </SegmentedControl.Root>
          )}
        </Flex>
      </div>
      <Card size="3">
        {result === undefined && (
          <Flex align="center" gap="2">
            <Spinner /> <Text color="gray">Loading the guide…</Text>
          </Flex>
        )}
        {result?.state === 'missing' && (
          <Callout.Root color="amber" role="status">
            <Callout.Text>
              This server has no help guides yet. They arrive with an update; ask whoever runs it.
            </Callout.Text>
          </Callout.Root>
        )}
        {result?.state === 'failed' && (
          <Callout.Root color="red" role="alert">
            <Callout.Text>
              The guide could not be loaded. Check your connection and try again.
            </Callout.Text>
          </Callout.Root>
        )}
        {result?.state === 'ready' && (
          <GuideMarkdown
            text={result.text}
            remarkPlugins={PLUGINS}
            imageSrc={guideImagePath}
            onOpenGuide={open}
          />
        )}
      </Card>
    </Flex>
  );
}
