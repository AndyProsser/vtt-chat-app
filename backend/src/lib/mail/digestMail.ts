import type { DigestContent, DigestTable } from '../digest/digestService.js';
import { escapeHtml } from './escape.js';
import { emailLayout } from './layout.js';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "41 new chat messages, 2 sessions recorded, 1 summary ready": only the parts that are not zero. */
function parts(t: Pick<DigestTable, 'chat' | 'sessions' | 'summaries'>): string {
  const out: string[] = [];
  if (t.chat > 0) out.push(plural(t.chat, 'new chat message', 'new chat messages'));
  if (t.sessions > 0) out.push(plural(t.sessions, 'session recorded', 'sessions recorded'));
  if (t.summaries > 0) out.push(plural(t.summaries, 'summary ready', 'summaries ready'));
  return out.join(', ');
}

const FOOTER =
  'You get this because you turned on the weekly digest. To stop it, open the web app and switch it off under Menu, Notifications.';

/** The weekly digest: counts only, never a line of chat, a handout or a summary. */
export function renderDigestMail(
  digest: DigestContent,
  publicUrl: string,
): { subject: string; text: string; html: string } {
  const url = `${publicUrl.replace(/\/+$/, '')}/app`;
  const sum = (key: 'chat' | 'sessions' | 'summaries') =>
    digest.tables.reduce((n, t) => n + t[key], 0);
  const n = digest.tables.length;
  const headline = `${n} ${n === 1 ? 'table had' : 'tables had'} activity: ${parts({
    chat: sum('chat'),
    sessions: sum('sessions'),
    summaries: sum('summaries'),
  })}`;
  const text = [
    headline,
    '',
    ...digest.tables.map((t) => `${t.name}: ${parts(t)}`),
    '',
    `Open the app: ${url}`,
    '',
    FOOTER,
    '',
  ].join('\n');
  const rows = digest.tables
    .map(
      (t) =>
        `<p style="margin:0 0 8px;"><strong>${escapeHtml(t.name)}</strong><br>${escapeHtml(parts(t))}</p>`,
    )
    .join('');
  return {
    subject: 'Your week at the tables',
    text,
    html: emailLayout({
      title: 'Your week at the tables',
      preheader: headline,
      heading: 'Your week at the tables',
      bodyHtml: `<p style="margin:0 0 16px;">${escapeHtml(headline)}</p>${rows}`,
      buttonLabel: 'Open VTT Chat',
      buttonUrl: url,
      footer: FOOTER,
    }),
  };
}
