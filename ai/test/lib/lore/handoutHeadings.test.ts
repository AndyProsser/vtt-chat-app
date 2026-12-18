import { describe, expect, it } from 'vitest';

import { headingHandouts } from '../../../src/lib/lore/handoutHeadings.js';

const APPENDIX = `# APPENDIX C: PARTY HANDOUTS (5)

Paste these into your app.

---

### HANDOUT 1 — THE JOB

**Title:** The Ember Vault — The Job
**Type:** Party

> **The Offer**
>
> Deadsnows needs you. A tremor cracked open a sealed vault.

---

### HANDOUT 2 — MINER'S JOURNAL PAGE

> The foreman wrote: do not dig toward the crown, it is awake.

---

# APPENDIX D: INDIVIDUAL HANDOUTS (4)

### HANDOUT A — THE CLERIC

Your holy symbol is warm.
`;

describe('headingHandouts', () => {
  it('reads what is under a handout heading, up to the next rule', () => {
    const found = headingHandouts(APPENDIX);
    expect(found.map((h) => h.title)).toEqual([
      'The Ember Vault — The Job',
      "MINER'S JOURNAL PAGE",
      'THE CLERIC',
    ]);
    expect(found[0]!.body).toBe(
      '> **The Offer**\n>\n> Deadsnows needs you. A tremor cracked open a sealed vault.',
    );
    expect(found[0]!.body).not.toContain('**Title:**');
    expect(APPENDIX.slice(found[1]!.start).trimStart()).toMatch(/^> The foreman wrote/);
  });

  it('ignores a heading that only mentions handouts, and a handout with nothing under it', () => {
    expect(headingHandouts('# APPENDIX C: PARTY HANDOUTS (5)\n\ntext\n')).toEqual([]);
    expect(headingHandouts('### HANDOUT 3 — EMPTY\n\n---\n\nmore\n')).toEqual([]);
    expect(headingHandouts('## Handouts\n\n- **Pin the 5 party handouts**\n')).toEqual([]);
  });

  it('stays fast on a very long line of spaces', () => {
    const started = Date.now();
    headingHandouts(`### ${' '.repeat(200_000)}x\n\n${'#'.repeat(50_000)} \n`);
    expect(Date.now() - started).toBeLessThan(500);
  });
});
