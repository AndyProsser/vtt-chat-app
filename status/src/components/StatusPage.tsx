import { Badge, Card, Flex, Heading, Progress, Text, Tooltip } from '@radix-ui/themes';
import type { ReactNode } from 'react';

import { SERVICE_LABELS } from '../consts/index.js';
import poster from '../assets/poster-fumble.webp';
import { PictureBanner } from './PictureBanner.js';
import { SiteHeader } from './SiteHeader.js';
import { useServerVersion } from '../hooks/useServerVersion.js';
import { useStatus } from '../hooks/useStatus.js';
import {
  ago,
  aiPill,
  headline,
  loadColor,
  modePills,
  queuePills,
  type Pill,
  type TipPill,
} from '../lib/summary.js';
import type { StatusSnapshot } from '../types/index.js';

export function StatusPage() {
  const { snapshot, reachable } = useStatus();
  return (
    <div className="site-shell">
      <SiteHeader current="status" />
      <Flex direction="column" gap="4" className="site-column" asChild>
        <main>
          <PictureBanner src={poster} className="banner-nat1">
            <Heading size="5">Is the table up?</Heading>
          </PictureBanner>
          {!snapshot && reachable && <Text color="gray">Checking the server…</Text>}
          {!reachable && (
            <Banner
              tone="down"
              text="Cannot reach the server"
              note={snapshot ? 'Showing the last known state.' : undefined}
            />
          )}
          {snapshot && reachable && <Body snapshot={snapshot} />}
          {snapshot && !reachable && <Body snapshot={snapshot} stale />}
        </main>
      </Flex>
    </div>
  );
}

function Banner({
  tone,
  text,
  note,
}: {
  tone: 'ok' | 'warn' | 'down';
  text: string;
  note?: string | undefined;
}) {
  return (
    <div className={`status-banner status-banner-${tone}`} role="status">
      <span className="status-dot" aria-hidden />
      <Flex direction="column">
        <Heading size="5" as="h2">
          {text}
        </Heading>
        {note && <Text size="2">{note}</Text>}
      </Flex>
    </div>
  );
}

function Body({ snapshot, stale = false }: { snapshot: StatusSnapshot; stale?: boolean }) {
  const h = headline(snapshot);
  const version = useServerVersion();
  const { ai, pipeline, storage, load } = snapshot;
  const recording = snapshot.recording.active;
  return (
    <>
      {!stale && <Banner tone={h.tone} text={h.text} />}
      <Section title="Services">
        {snapshot.services
          .filter((s) => s.name !== 'storage')
          .map((s) => (
            <Row key={s.name} label={SERVICE_LABELS[s.name] ?? s.name}>
              <Pills
                pills={[
                  s.ok ? { label: 'Running', color: 'green' } : { label: 'Down', color: 'red' },
                ]}
              />
            </Row>
          ))}
        {ai && (
          <>
            <Row label="Transcription">
              <Pills pills={[aiPill(ai.transcription)]} />
            </Row>
            <Row label="Summaries">
              <Pills pills={[aiPill(ai.summaries)]} />
            </Row>
          </>
        )}
      </Section>
      <Section title="Right now">
        <Row label="Players">
          <Pills
            pills={[
              {
                label: `${snapshot.players.online} online`,
                color: snapshot.players.online > 0 ? 'green' : 'gray',
              },
            ]}
          />
        </Row>
        <Row label="Recording">
          <Pills
            pills={[
              recording > 0
                ? { label: recording === 1 ? '● Live' : `● ${recording} live`, color: 'red' }
                : { label: 'Off', color: 'gray' },
            ]}
          />
        </Row>
        {version && (
          <Row label="Version">
            <Flex gap="1" align="center">
              <Pills pills={[{ label: version.version, color: 'violet' }]} />
              <ProtocolPill protocol={version.protocol} />
            </Flex>
          </Row>
        )}
      </Section>
      <Section title="AI processing">
        {ai ? (
          <>
            <Row label="Transcription">
              <Pills pills={modePills(ai.transcription)} />
            </Row>
            <Row label="Summaries">
              <Pills pills={modePills(ai.summaries)} />
            </Row>
            {pipeline && (
              <Row label="Queue">
                <Pills pills={queuePills(pipeline)} />
              </Row>
            )}
            {pipeline?.last && (
              <Row label="Last job">
                <Pills
                  pills={[
                    pipeline.last.state === 'done'
                      ? { label: 'Finished', color: 'green' }
                      : { label: 'Failed', color: 'red' },
                    { label: ago(pipeline.last.at, snapshot.at), color: 'gray' },
                  ]}
                />
              </Row>
            )}
          </>
        ) : (
          <Row label="AI">
            <Pills pills={modePills(null)} />
          </Row>
        )}
      </Section>
      {(load || storage) && (
        <Section title="System load">
          {load && <Meter label="CPU" percent={load.cpu} />}
          {load && <Meter label="Memory" percent={load.memory} />}
          {storage && <Meter label="Disk" percent={100 - storage.freePercent} />}
        </Section>
      )}
      <Text size="1" color="gray">
        Updated {ago(snapshot.at, Date.now())}. This page refreshes itself while it is open.
      </Text>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <Flex direction="column" gap="2">
        <Heading size="3" as="h2">
          {title}
        </Heading>
        {children}
      </Flex>
    </Card>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Flex justify="between" align="center" gap="3">
      <Text>{label}</Text>
      {children}
    </Flex>
  );
}

/** Pills in a row. One with a `tip` explains itself on hover or focus (a tap, on a phone). */
function Pills({ pills }: { pills: (Pill | TipPill)[] }) {
  return (
    <Flex gap="1" wrap="wrap" justify="end">
      {pills.map((p) => {
        const pill = (
          <Badge
            key={p.label}
            color={p.color}
            radius="full"
            {...('tip' in p ? { tabIndex: 0, style: { cursor: 'help' } } : {})}
          >
            {p.label}
          </Badge>
        );
        return 'tip' in p ? (
          <Tooltip key={p.label} content={p.tip}>
            {pill}
          </Tooltip>
        ) : (
          pill
        );
      })}
    </Flex>
  );
}

/** The wire protocol: it means nothing to most people, so a plug and a number; the name is in the tooltip. */
function ProtocolPill({ protocol }: { protocol: number }) {
  return (
    <Badge
      color="gray"
      radius="full"
      role="img"
      aria-label={`Protocol ${protocol}`}
      title={`Protocol ${protocol}`}
    >
      <svg
        viewBox="0 0 24 24"
        width="12"
        height="12"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z" />
      </svg>
      {protocol}
    </Badge>
  );
}

function Meter({ label, percent }: { label: string; percent: number }) {
  return (
    <div className="status-meter">
      <Text>{label}</Text>
      <Progress value={percent} color={loadColor(percent)} size="2" aria-label={label} />
      <Text size="2" color="gray" className="status-meter-value">
        {percent}%
      </Text>
    </div>
  );
}
