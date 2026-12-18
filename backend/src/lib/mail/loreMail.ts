import { escapeHtml } from './escape.js';
import { emailLayout } from './layout.js';

export interface LoreReadyContent {
  campaignName: string;
  status: 'done' | 'failed';
  /** Suggestions waiting for the DM when the build ended. */
  waiting: number;
}

const FOOTER =
  'You get this because you pressed Transmute in Lore Import. It is sent only when the server has mail set up, and it never contains your material.';

/** The "your transmutation has finished" email: counts and the campaign's name, never a line of the DM's sources. */
export function renderLoreReadyMail(
  content: LoreReadyContent,
  publicUrl: string,
): { subject: string; text: string; html: string } {
  const url = `${publicUrl.replace(/\/+$/, '')}/app`;
  const { campaignName, status, waiting } = content;
  const subject =
    status === 'failed'
      ? 'Lore Import could not finish'
      : waiting === 0
        ? 'Lore Import has finished: nothing new to review'
        : `Lore Import: ${waiting} ${waiting === 1 ? 'suggestion is' : 'suggestions are'} ready to review`;
  const body =
    status === 'failed'
      ? `The transmutation for ${campaignName} could not finish. Nothing was lost: open Lore Import and choose Transmute again.`
      : waiting === 0
        ? `The transmutation for ${campaignName} has finished and found nothing new to suggest.`
        : `The transmutation for ${campaignName} has finished. ${waiting} ${waiting === 1 ? 'suggestion is' : 'suggestions are'} waiting for you to accept or skip, one at a time, in Lore Import.`;
  return {
    subject,
    text: [body, '', `Open the app: ${url}`, '', FOOTER, ''].join('\n'),
    html: emailLayout({
      title: subject,
      preheader: body,
      heading: subject,
      bodyHtml: `<p style="margin:0 0 16px;">${escapeHtml(body)}</p>`,
      buttonLabel: 'Open VTT Chat',
      buttonUrl: url,
      footer: FOOTER,
    }),
  };
}
