import { describe, expect, it } from 'vitest';

import { renderLoreReadyMail } from '../../../src/lib/mail/loreMail.js';

const url = 'https://play.example.com/';

describe('the Lore Import email', () => {
  it('says how many suggestions are waiting, with a link, and never the DM’s material', () => {
    const mail = renderLoreReadyMail(
      { campaignName: 'The <Cellar>', status: 'done', waiting: 43 },
      url,
    );
    expect(mail.subject).toBe('Lore Import: 43 suggestions are ready to review');
    expect(mail.text).toContain('The <Cellar>');
    expect(mail.text).toContain('43 suggestions');
    expect(mail.text).toContain('https://play.example.com/app');
    expect(mail.html).toContain('The &#60;Cellar&#62;');
    expect(mail.html).not.toContain('<Cellar>');
  });

  it('uses the singular for one, and says so when there is nothing new', () => {
    expect(
      renderLoreReadyMail({ campaignName: 'T', status: 'done', waiting: 1 }, url).subject,
    ).toBe('Lore Import: 1 suggestion is ready to review');
    expect(
      renderLoreReadyMail({ campaignName: 'T', status: 'done', waiting: 0 }, url).subject,
    ).toBe('Lore Import has finished: nothing new to review');
  });

  it('says when a build could not finish', () => {
    const mail = renderLoreReadyMail({ campaignName: 'T', status: 'failed', waiting: 0 }, url);
    expect(mail.subject).toBe('Lore Import could not finish');
    expect(mail.text).toMatch(/Transmute again/);
  });
});
