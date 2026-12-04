import { describe, expect, it } from 'vitest';

import { renderDigestMail } from '../../../src/lib/mail/digestMail.js';

const digest = {
  tables: [
    { name: 'The Cellar', chat: 41, sessions: 2, summaries: 1 },
    { name: 'Moon & <Stars>', chat: 0, sessions: 0, summaries: 1 },
  ],
};

describe('the digest email', () => {
  const mail = renderDigestMail(digest, 'https://play.example.com/');
  it('says it in counts, in the subject line and in the text', () => {
    expect(mail.subject).toBe('Your week at the tables');
    expect(mail.text).toContain(
      '2 tables had activity: 41 new chat messages, 2 sessions recorded, 2 summaries ready',
    );
    expect(mail.text).toContain(
      'The Cellar: 41 new chat messages, 2 sessions recorded, 1 summary ready',
    );
    expect(mail.text).toContain('Moon & <Stars>: 1 summary ready');
  });
  it('links to the web app, and says where to turn it off', () => {
    expect(mail.text).toContain('https://play.example.com/app');
    expect(mail.text).toMatch(/Notifications/);
  });
  it('escapes table names in the html', () => {
    expect(mail.html).toContain('Moon &#38; &#60;Stars&#62;');
    expect(mail.html).not.toContain('<Stars>');
  });
  it('uses the singular for one of anything', () => {
    const one = renderDigestMail(
      { tables: [{ name: 'T', chat: 1, sessions: 1, summaries: 1 }] },
      'https://x.example',
    );
    expect(one.text).toContain(
      '1 table had activity: 1 new chat message, 1 session recorded, 1 summary ready',
    );
  });
});
