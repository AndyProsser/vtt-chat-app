import { describe, expect, it } from 'vitest';

import { parseTemplateLine } from '../../src/lib/loreTemplate.js';

describe('the import template', () => {
  it.each([
    [
      '- Greywick: a fishing town.',
      { name: 'Greywick', aliases: [], parent: null, gist: 'a fishing town.' },
    ],
    [
      '- Mother Tidewarden (also: the Warden, Ma Tide): runs the harbour.',
      {
        name: 'Mother Tidewarden',
        aliases: ['the Warden', 'Ma Tide'],
        parent: null,
        gist: 'runs the harbour.',
      },
    ],
    [
      '- The Net Loft (in: Greywick): smells of tar.',
      { name: 'The Net Loft', aliases: [], parent: 'Greywick', gist: 'smells of tar.' },
    ],
    [
      '- The Net Loft (also: the Loft) (in: Greywick): smells of tar.',
      { name: 'The Net Loft', aliases: ['the Loft'], parent: 'Greywick', gist: 'smells of tar.' },
    ],
  ])('reads %s', (line, expected) => expect(parseTemplateLine(line)).toEqual(expected));

  it.each(['Greywick is a town.', '- no colon here', '- : no name', '- Greywick:'])(
    'leaves %s to the AI',
    (line) => expect(parseTemplateLine(line)).toBeNull(),
  );
});
