import type { AiComponent, Pipeline, StatusSnapshot } from '../types/index.js';

/** The one line at the top: what a player wants to know first. */
export function headline(s: StatusSnapshot): { tone: 'ok' | 'warn' | 'down'; text: string } {
  const down = s.services.filter((x) => !x.ok);
  if (down.length === 0) return { tone: 'ok', text: 'Everything is running' };
  const voiceDown = down.some((x) => x.name === 'livekit');
  const appDown = down.some((x) => x.name === 'database' || x.name === 'backend');
  if (appDown) return { tone: 'down', text: 'The server has a problem' };
  if (voiceDown) return { tone: 'warn', text: 'Voice is not working right now' };
  return { tone: 'warn', text: 'Something is degraded' };
}

export interface Pill {
  label: string;
  color: 'green' | 'amber' | 'red' | 'blue' | 'violet' | 'gray';
}

export function aiPill(c: AiComponent): Pill {
  switch (c.state) {
    case 'up':
      return { label: 'Running', color: 'green' };
    case 'downloading':
      return { label: `Downloading ${c.percent ?? 0}%`, color: 'blue' };
    case 'unknown':
      return { label: 'Not checked', color: 'gray' };
    case 'down':
      // Another machine that does not answer is usually just switched off.
      return c.where === 'server'
        ? { label: 'Down', color: 'red' }
        : { label: 'Offline', color: 'amber' };
  }
}

const WHERE: Record<AiComponent['where'], Pill> = {
  server: { label: 'Local', color: 'green' },
  network: { label: 'Remote · your network', color: 'violet' },
  offsite: { label: 'Remote · off-site', color: 'amber' },
  cloud: { label: 'Cloud', color: 'amber' },
};

export const wherePill = (where: AiComponent['where']): Pill => WHERE[where];

export function queuePills(p: Pipeline): Pill[] {
  const pills: Pill[] = [];
  if (p.running > 0) pills.push({ label: `${p.running} processing`, color: 'blue' });
  if (p.queued > 0) pills.push({ label: `${p.queued} waiting`, color: 'amber' });
  if (p.failed > 0) pills.push({ label: `${p.failed} failed`, color: 'red' });
  return pills.length > 0 ? pills : [{ label: 'Idle', color: 'gray' }];
}

export const loadColor = (percent: number): 'green' | 'amber' | 'red' =>
  percent >= 90 ? 'red' : percent >= 70 ? 'amber' : 'green';

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago". */
export function ago(at: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - at) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  return `${Math.floor(hours / 24)} days ago`;
}
