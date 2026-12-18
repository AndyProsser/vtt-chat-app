import { isBadLink } from '../lib/realtime/connectionLog.js';
import type { ConnectionRow } from '../lib/realtime/connectionLogStore.js';

/** One person's link at one table over the window asked for. */
export interface LinkSummary {
  campaignId: string;
  userId: string;
  samples: number;
  /** Samples that were audibly bad (see `isBadLink`). */
  bad: number;
  rttAvg: number;
  rttMax: number;
  jitterAvg: number;
  jitterMax: number;
  lossAvg: number;
  lossMax: number;
  /** Times they went offline, which is a drop unless they meant to leave. */
  drops: number;
  /** Whether the last thing the log saw was them coming online (true) or going offline (false). */
  online: boolean | null;
  lastSeen: number;
}

const avg = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const max = (xs: number[]): number => (xs.length ? Math.max(...xs) : 0);

/** Boils the raw rows down to one line per person and table, the worst first. */
export function summarise(rows: readonly ConnectionRow[]): LinkSummary[] {
  const groups = new Map<string, ConnectionRow[]>();
  for (const r of rows) {
    const key = `${r.campaignId}:${r.userId}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const out: LinkSummary[] = [];
  for (const list of groups.values()) {
    const samples = list.filter((r) => r.kind === 'sample');
    const rtt = samples.map((r) => r.rttMs ?? 0);
    const jitter = samples.map((r) => r.jitterMs ?? 0);
    const loss = samples.map((r) => r.lossPct ?? 0);
    const link = list.filter((r) => r.kind === 'online' || r.kind === 'offline');
    const first = list[0]!;
    out.push({
      campaignId: first.campaignId,
      userId: first.userId,
      samples: samples.length,
      bad: samples.filter((r) =>
        isBadLink({ rttMs: r.rttMs ?? 0, jitterMs: r.jitterMs ?? 0, lossPct: r.lossPct ?? 0 }),
      ).length,
      rttAvg: avg(rtt),
      rttMax: max(rtt),
      jitterAvg: avg(jitter),
      jitterMax: max(jitter),
      lossAvg: avg(loss),
      lossMax: max(loss),
      drops: list.filter((r) => r.kind === 'offline').length,
      online: link.length ? link[link.length - 1]!.kind === 'online' : null,
      lastSeen: list[list.length - 1]!.at,
    });
  }
  return out.sort((a, b) => b.drops - a.drops || b.bad - a.bad || b.lossMax - a.lossMax);
}

const EVENT_TEXT: Record<Exclude<ConnectionRow['kind'], 'sample'>, string> = {
  online: 'came online',
  offline: 'went offline',
  'voice-in': 'joined voice',
  'voice-out': 'left voice',
};

/** The events, and the samples that were bad, of one person's log, oldest first: what to read after a bad night. */
export function timeline(
  rows: readonly ConnectionRow[],
): { at: number; text: string; bad: boolean }[] {
  const lines: { at: number; text: string; bad: boolean }[] = [];
  for (const r of rows) {
    if (r.kind !== 'sample') {
      lines.push({ at: r.at, text: EVENT_TEXT[r.kind], bad: r.kind === 'offline' });
      continue;
    }
    const s = { rttMs: r.rttMs ?? 0, jitterMs: r.jitterMs ?? 0, lossPct: r.lossPct ?? 0 };
    if (isBadLink(s))
      lines.push({
        at: r.at,
        text: `bad link: ${Math.round(s.rttMs)} ms round trip, ${Math.round(s.jitterMs)} ms jitter, ${s.lossPct.toFixed(1)}% loss`,
        bad: true,
      });
  }
  return lines;
}
