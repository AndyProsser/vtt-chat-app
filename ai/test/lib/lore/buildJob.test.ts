import { describe, expect, it } from 'vitest';

import { createLoreBuildHandler } from '../../../src/lib/lore/buildJob.js';
import { MemoryLoreBuildStore } from '../../../src/lib/lore/store.js';
import type { Job } from '../../../src/types/index.js';

const job = { id: 'j1', kind: 'lore-build', campaignId: 'c1' } as unknown as Job;

function setup(sources: { id: string; text: string }[], pieceChars = 30) {
  const store = new MemoryLoreBuildStore();
  for (const s of sources)
    store.sources.set(s.id, {
      id: s.id,
      title: s.id,
      text: s.text,
      contentHash: `h-${s.id}`,
      builtHash: null,
    });
  store.build = { status: 'queued', done: 0, total: 0 };
  const asked: string[] = [];
  let answer = async (prompt: string): Promise<string> => {
    void prompt;
    return 'NONE';
  };
  let gates = 0;
  const handler = createLoreBuildHandler({
    store,
    ask: async () => (prompt) => {
      asked.push(prompt);
      return answer(prompt);
    },
    gate: async () => void (gates += 1),
    pieceChars,
  });
  return {
    store,
    asked,
    handler,
    gates: () => gates,
    answers: (fn: (prompt: string) => Promise<string>) => void (answer = fn),
    run: () => handler.run(job),
  };
}

const note =
  'NOTE | Premise | A curse lies on Greywick. | cursed\nENTRY | place | Greywick | - | a cursed town | - | Greywick';

describe('the build job', () => {
  it('asks once more when the model aborts an answer (Ollama: token repeat limit reached)', async () => {
    const t = setup([{ id: 's1', text: 'Greywick is cursed.' }]);
    let calls = 0;
    t.answers(async () => {
      if (++calls === 1) throw new Error('ollama: prediction aborted, token repeat limit reached');
      return note;
    });
    await t.run();
    expect(calls).toBe(2);
    expect(t.store.items.some((i) => i.body.kind === 'notes')).toBe(true);
  });

  it('leaves a model that fails twice to the job’s own retry', async () => {
    const t = setup([{ id: 's1', text: 'Greywick is cursed.' }]);
    t.answers(async () => {
      throw new Error('ollama is down');
    });
    await expect(t.run()).rejects.toThrow('ollama is down');
    expect(t.asked).toHaveLength(2);
  });

  it('asks nothing of the model for a source that is only template lines', async () => {
    const t = setup([{ id: 's1', text: '## Places\n- Greywick: a fishing town.' }]);
    await t.run();
    expect(t.asked).toEqual([]);
    expect(t.store.entries.map((e) => e.name)).toEqual(['Greywick']);
    expect(t.store.items.map((i) => i.body)).toEqual([
      {
        kind: 'notes',
        section: 'Places',
        before: '',
        after: '- Greywick: a fishing town.',
        excerpts: ['- Greywick: a fishing town.'],
      },
    ]);
  });

  it('suggests a section with the DM’s own words kept, first', async () => {
    const t = setup([{ id: 's1', text: 'Greywick is cursed.' }]);
    t.store.notesBody = '## Premise\nPirates, mostly.';
    t.answers(async () => note);
    await t.run();
    expect(t.store.items[0]?.body).toMatchObject({
      section: 'Premise',
      before: 'Pirates, mostly.',
      after: 'Pirates, mostly.\n\nA curse lies on Greywick.',
    });
  });

  it('suggests nothing for a section that already says it', async () => {
    const t = setup([{ id: 's1', text: 'Greywick is cursed.' }]);
    t.store.notesBody = '## Premise\nA curse lies on Greywick.';
    t.answers(async () => note);
    await t.run();
    expect(t.store.items.filter((i) => i.body.kind === 'notes')).toEqual([]);
  });

  it('marks the build done, with its pieces counted', async () => {
    const t = setup([{ id: 's1', text: 'Greywick is cursed.' }]);
    await t.run();
    expect(t.store.build).toEqual({ status: 'done', done: 1, total: 1 });
    expect(t.store.sources.get('s1')?.builtHash).toBe('h-s1');
  });

  it('leaves built_hash alone for a source edited during the run, so the next build reads it', async () => {
    const t = setup([{ id: 's1', text: 'Greywick is cursed.' }]);
    t.answers(async () => {
      t.store.sources.get('s1')!.contentHash = 'edited';
      return note;
    });
    await t.run();
    expect(t.store.sources.get('s1')?.builtHash).toBeNull();
    expect(t.store.items).toEqual([]);
    expect(t.store.entries).toEqual([]);
  });

  it('writes no entries or items from a source deleted during the run', async () => {
    const t = setup([{ id: 's1', text: 'Greywick is cursed.' }]);
    t.answers(async () => {
      t.store.sources.delete('s1');
      return note;
    });
    await t.run();
    expect(t.store.items).toEqual([]);
    expect(t.store.entries).toEqual([]);
  });

  it('still keeps what the other sources gave when one is edited during the run', async () => {
    const t = setup([
      { id: 's1', text: '## Places\n- Saltmere: a marsh.' },
      { id: 's2', text: 'Greywick is cursed.' },
    ]);
    t.answers(async () => {
      t.store.sources.get('s2')!.contentHash = 'edited';
      return note;
    });
    await t.run();
    expect(t.store.entries.map((e) => e.name)).toEqual(['Saltmere']);
    expect(t.store.sources.get('s1')?.builtHash).toBe('h-s1');
    expect(t.store.sources.get('s2')?.builtHash).toBeNull();
    expect(t.store.build?.status).toBe('done');
  });

  it('after a crash on piece 3 of 4, the retry makes two model calls and ends with one copy of everything', async () => {
    const lines = [
      'Greywick is a cursed town.',
      'The harbour freezes in June.',
      'Nobody rings the old bell.',
      'The lamps burn green here.',
    ];
    const t = setup([{ id: 's1', text: lines.join('\n') }]);
    let calls = 0;
    t.answers(async () => {
      calls += 1;
      if (calls === 3 || calls === 4) throw new Error('the worker died');
      return note;
    });
    await expect(t.run()).rejects.toThrow('the worker died');
    t.asked.length = 0;
    await t.run();
    expect(t.asked).toHaveLength(2);
    expect(t.store.entries).toHaveLength(1);
    expect(t.store.items).toHaveLength(1);
  });

  it('re-reads a built source that still has a waiting item, replacing the item', async () => {
    const t = setup([{ id: 's1', text: '## Places\n- Greywick: a fishing town.' }]);
    await t.run();
    t.store.sources.set('s2', {
      id: 's2',
      title: 's2',
      text: '## Places\n- Saltmere: a marsh.',
      contentHash: 'h-s2',
      builtHash: null,
    });
    t.store.build = { status: 'queued', done: 0, total: 0 };
    await t.run();
    const notes = t.store.items.filter((i) => i.body.kind === 'notes');
    expect(notes).toHaveLength(1);
    expect(notes[0]?.body).toMatchObject({
      after: '- Greywick: a fishing town.\n\n- Saltmere: a marsh.',
    });
  });

  it('does not re-read a built source whose items are all answered', async () => {
    const t = setup([{ id: 's1', text: 'Greywick is cursed.' }]);
    t.answers(async () => note);
    await t.run();
    for (const i of t.store.items) i.state = 'skipped';
    t.asked.length = 0;
    t.store.chunks.clear();
    await t.run();
    expect(t.asked).toEqual([]);
  });

  it('waits on the gate before every model call', async () => {
    const t = setup([
      { id: 's1', text: 'Greywick is a cursed town.\nThe harbour freezes in June.' },
    ]);
    await t.run();
    expect(t.asked.length).toBe(2);
    expect(t.gates()).toBe(2);
  });

  it('marks the build failed when the job gives up', async () => {
    const t = setup([]);
    await t.handler.onGiveUp?.(job, 'no model');
    expect(t.store.build?.status).toBe('failed');
  });
});

describe('handouts, loot and contradictions', () => {
  const kinds = (t: ReturnType<typeof setup>) => t.store.items.map((i) => i.body);

  it('cuts a handout out of the source, word for word', async () => {
    const t = setup([
      { id: 's1', text: 'To whoever finds this: run, and do not look back at what is behind you.' },
    ]);
    t.answers(
      async () => 'HANDOUT | A warning | To whoever finds | look back at what is behind you.',
    );
    await t.run();
    expect(kinds(t)).toEqual([
      {
        kind: 'handout',
        title: 'A warning',
        body: 'To whoever finds this: run, and do not look back at what is behind you.',
        pictureSourceId: null,
      },
    ]);
  });

  it('finds the handouts under the DM’s own headings even when the model finds none', async () => {
    const t = setup([
      {
        id: 's1',
        text: [
          '# THE VAULT',
          '',
          'Post Handout 1 after the first beat.',
          '',
          '# APPENDIX C: PARTY HANDOUTS (2)',
          '',
          '---',
          '',
          '### HANDOUT 1 — THE JOB',
          '',
          '**Title:** The Ember Vault — The Job',
          '**Type:** Party',
          '',
          '> Deadsnows needs you. A tremor cracked open a sealed vault beneath the mine.',
          '',
          '---',
          '',
          '### HANDOUT 2 — CROWN LORE',
          '',
          '> The crown sings to anyone who holds it, and the song is very beautiful.',
          '',
        ].join('\n'),
      },
    ]);
    t.answers(async () => 'NONE');
    await t.run();
    expect(kinds(t)).toEqual([
      {
        kind: 'handout',
        title: 'The Ember Vault — The Job',
        body: '> Deadsnows needs you. A tremor cracked open a sealed vault beneath the mine.',
        pictureSourceId: null,
      },
      {
        kind: 'handout',
        title: 'Crown Lore',
        body: '> The crown sings to anyone who holds it, and the song is very beautiful.',
        pictureSourceId: null,
      },
    ]);
  });

  it('keeps a handout under a handout heading even when its words read like an item', async () => {
    const t = setup([
      {
        id: 's1',
        text: '### HANDOUT 5 — CROWN LORE\n\n> A blackened circlet (requires attunement) hums when held to the ear.\n',
      },
    ]);
    t.answers(async () => 'NONE');
    await t.run();
    expect((kinds(t)[0] as { title: string }).title).toBe('Crown Lore');
  });

  it('asks a notes-only question of a piece that came back with no note, and only then', async () => {
    const text = 'Greywick is a cursed town. The harbour freezes in June. '.repeat(20);
    const t = setup([{ id: 's1', text }]);
    t.answers(async (prompt) =>
      prompt.includes('Four kinds of record')
        ? 'ENTRY | place | Greywick | - | a cursed town | - | Greywick is a cursed town.'
        : 'NOTE | Premise | A cursed harbour town. | Greywick is a cursed town.',
    );
    await t.run();
    expect(t.asked.length).toBe(2);
    expect(kinds(t).some((b) => b.kind === 'notes')).toBe(true);
  });

  it('does not ask for notes again when the first answer had one', async () => {
    const text = 'Greywick is a cursed town. The harbour freezes in June. '.repeat(20);
    const t = setup([{ id: 's1', text }]);
    t.answers(async () => 'NOTE | Premise | A cursed harbour town. | Greywick is a cursed town.');
    await t.run();
    expect(t.asked.length).toBe(1);
  });

  it('finds a handout whose words the model put in quotation marks', async () => {
    const t = setup([
      { id: 's1', text: 'To whoever finds this: run, and do not look back at what is behind you.' },
    ]);
    t.answers(
      async () => 'HANDOUT | A warning | "To whoever finds" | "look back at what is behind you."',
    );
    await t.run();
    expect((kinds(t)[0] as { body: string }).body).toBe(
      'To whoever finds this: run, and do not look back at what is behind you.',
    );
  });

  it('drops a handout whose words are not in the source', async () => {
    const t = setup([{ id: 's1', text: 'The harbour is quiet.' }]);
    t.answers(
      async () => 'HANDOUT | A warning | To whoever finds | look back at what is behind you.',
    );
    await t.run();
    expect(kinds(t)).toEqual([]);
  });

  const adventure = [
    '# APPENDIX C: PARTY HANDOUTS',
    '',
    '### HANDOUT 2 — MINER’S JOURNAL PAGE',
    '',
    '**Title:** Found in the Collapsed Adit',
    '',
    '> *the crown sings. We dug toward the song.*',
    '>',
    '> *— Joran Vex, foreman*',
    '',
    '---',
    '',
    '### HANDOUT 3 — COUNTDOWN TRACKER',
    '',
    '> **BEATS REMAINING: 6.** The mountain groans, and a little more of the roof comes down.',
    '',
    '---',
    '',
    '## DM CHECKLIST',
    '',
    'The Cinder Crown is the villain. Do not tell the players.',
  ].join('\n');

  it('stops a handout at the next heading or rule, so a long cut cannot take the DM’s secrets with it', async () => {
    const t = setup([{ id: 's1', text: adventure }], 8000);
    t.answers(async () => 'HANDOUT | Journal | > *the crown sings | Do not tell the players.');
    await t.run();
    const [handout] = kinds(t) as { body: string }[];
    expect(handout?.body).toBe(
      '> *the crown sings. We dug toward the song.*\n>\n> *— Joran Vex, foreman*',
    );
    expect(handout?.body).not.toContain('villain');
  });

  it('takes the words under a heading when the model only named the heading', async () => {
    const t = setup([{ id: 's1', text: adventure }], 8000);
    t.answers(async () => 'HANDOUT | Tracker | HANDOUT 3 | COUNTDOWN TRACKER');
    await t.run();
    expect((kinds(t) as { body: string }[]).map((h) => h.body)).toContain(
      '> **BEATS REMAINING: 6.** The mountain groans, and a little more of the roof comes down.',
    );
  });

  it('looks for a handout’s words only in the part of the source the model was shown', async () => {
    // "the job" is also in an earlier heading; the model saw only the second part.
    const text = [
      '# THE JOB',
      '',
      'Intro.',
      '',
      '---',
      '',
      'The job is simple: go down, find the crown, and seal the vault behind you.',
    ].join('\n');
    const t = setup([{ id: 's1', text }], 40);
    t.answers(async (prompt) =>
      prompt.includes('seal the vault behind you')
        ? 'HANDOUT | The offer | The job is | seal the vault behind you.'
        : 'NONE',
    );
    await t.run();
    expect((kinds(t)[0] as { body: string }).body).toBe(
      'The job is simple: go down, find the crown, and seal the vault behind you.',
    );
  });

  it('drops a handout that is only a heading, and one that another handout already contains', async () => {
    const t = setup([{ id: 's1', text: adventure }], 8000);
    t.answers(async () =>
      [
        'HANDOUT | Heading only | ### HANDOUT 2 | MINER’S JOURNAL PAGE',
        'HANDOUT | Journal | > *the crown sings | foreman*',
        'HANDOUT | Same again | We dug toward the song | foreman*',
      ].join('\n'),
    );
    await t.run();
    // The two under the DM's headings, and nothing more: the model's cuts are a heading, and the journal again.
    expect((kinds(t) as { title: string }[]).map((h) => h.title)).toEqual([
      'Found in the Collapsed Adit',
      'Countdown Tracker',
    ]);
  });

  it('drops a handout that is only a label, not text written for the players', async () => {
    const t = setup([{ id: 's1', text: '## The Job\n\nThe Job\n\njournal page' }]);
    t.answers(
      async () =>
        'HANDOUT | The Job | The Job | The Job\nHANDOUT | Journal Page | journal page | journal page',
    );
    await t.run();
    expect(kinds(t)).toEqual([]);
  });

  const secret = [
    'THE EMBER VAULT — DM TRACKER. COUNTDOWN: 6 [ ] 5 [ ] 4 [ ] 3 [ ] 2 [ ] 1 [ ] COLLAPSE',
    'Wondrous item, rare (requires attunement). A circlet of blackened iron that hums when held.',
    'Whisper 4 (if attuned): you hear the crown call your name and you cannot stop listening.',
    'DM-only: the foreman was never lost, he was taken by the mountain and he is still alive.',
  ];

  it.each(secret)(
    'drops a handout that is the DM’s own guidance, an item or a whisper: %s',
    async (line) => {
      const t = setup([{ id: 's1', text: line }]);
      t.answers(
        async () =>
          `HANDOUT | Something | ${line.split(' ').slice(0, 3).join(' ')} | ${line.split(' ').slice(-3).join(' ')}`,
      );
      await t.run();
      expect(kinds(t)).toEqual([]);
    },
  );

  it('drops a handout that sits under a heading for whispers or the DM only', async () => {
    const text = [
      '## DM-only secrets',
      '',
      'Your holy symbol has been warm since you entered the mine. Not unpleasantly so, not yet.',
      '',
      '## Letters',
      '',
      'To whoever finds this: the vault is not empty and the stairs are not safe, so do turn back.',
    ].join('\n');
    const t = setup([{ id: 's1', text }], 8000);
    t.answers(async () =>
      [
        'HANDOUT | A warning | Your holy symbol | not yet.',
        'HANDOUT | A letter | To whoever finds this | do turn back.',
      ].join('\n'),
    );
    await t.run();
    expect((kinds(t) as { title: string }[]).map((h) => h.title)).toEqual(['A letter']);
  });

  it('makes a handout of a picture, titled from its file, without asking the model', async () => {
    const t = setup([]);
    t.store.sources.set('p1', {
      id: 'p1',
      title: 'harbour-map',
      text: '',
      picture: true,
      contentHash: 'h-p1',
      builtHash: null,
    });
    await t.run();
    expect(t.asked).toEqual([]);
    expect(kinds(t)).toEqual([
      { kind: 'handout', title: 'harbour-map', body: null, pictureSourceId: 'p1' },
    ]);
    expect(t.store.sources.get('p1')?.builtHash).toBe('h-p1');
  });

  it('suggests loot the source names, without a description it does not contain', async () => {
    const t = setup([{ id: 's1', text: '2 brass lanterns' }]);
    t.answers(async () => 'LOOT | brass lanterns | forged by elves | 2');
    await t.run();
    expect(kinds(t)).toEqual([
      { kind: 'loot', name: 'brass lanterns', description: '', quantity: 2 },
    ]);
  });

  describe('what the campaign already holds', () => {
    const letter =
      'To whoever finds this: run, and do not look back at what is behind you, for it follows.';
    const cut = 'HANDOUT | A warning | To whoever finds | what is behind you, for it follows.';

    it('does not suggest a handout the campaign has, whatever the case or spacing of its title', async () => {
      const t = setup([{ id: 's1', text: letter }]);
      t.store.heldHandouts.push({ title: '  a   WARNING ', body: letter });
      t.answers(async () => cut);
      await t.run();
      expect(kinds(t)).toEqual([]);
    });

    it('still suggests a different handout that only shares a title with one the campaign has', async () => {
      const t = setup([{ id: 's1', text: letter }]);
      t.store.heldHandouts.push({
        title: 'A warning',
        body: 'Quite another warning, written by hand.',
      });
      t.answers(async () => cut);
      await t.run();
      expect((kinds(t) as { title: string }[]).map((h) => h.title)).toEqual(['A warning']);
    });

    it('does not suggest a handout whose words the campaign has under another title', async () => {
      const t = setup([{ id: 's1', text: letter }]);
      t.store.heldHandouts.push({ title: 'Found note', body: letter.toUpperCase() });
      t.answers(async () => cut);
      await t.run();
      expect(kinds(t)).toEqual([]);
    });

    it('does not mistake a short existing handout for one it merely appears in', async () => {
      const t = setup([{ id: 's1', text: letter }]);
      t.store.heldHandouts.push({ title: 'Other', body: 'run' });
      t.answers(async () => cut);
      await t.run();
      expect((kinds(t) as { title: string }[]).map((h) => h.title)).toEqual(['A warning']);
    });

    it('does not suggest a picture whose title is a handout the campaign has', async () => {
      const t = setup([]);
      t.store.sources.set('p1', {
        id: 'p1',
        title: 'Harbour-Map',
        text: '',
        picture: true,
        contentHash: 'h-p1',
        builtHash: null,
      });
      t.store.heldHandouts.push({ title: 'harbour-map', body: null });
      await t.run();
      expect(kinds(t)).toEqual([]);
    });

    it('does not suggest loot that is already on the DM’s shelf', async () => {
      const t = setup([{ id: 's1', text: '2 brass lanterns' }]);
      t.store.heldLoot.push('Brass  Lanterns');
      t.answers(async () => 'LOOT | brass lanterns | - | 2');
      await t.run();
      expect(kinds(t)).toEqual([]);
    });

    it('suggests loot once when the model names it twice in different cases', async () => {
      const t = setup([{ id: 's1', text: 'A Potion of Fire Resistance sits on the shelf.' }]);
      t.answers(
        async () =>
          'LOOT | Potion of Fire Resistance | - | 1\nLOOT | potion of fire resistance | - | 1',
      );
      await t.run();
      expect(kinds(t)).toEqual([
        { kind: 'loot', name: 'Potion of Fire Resistance', description: '', quantity: 1 },
      ]);
    });

    it('suggests loot once when two sources both name it', async () => {
      const t = setup([
        { id: 's1', text: 'The vault holds a Gem of Brightness.' },
        { id: 's2', text: 'Rumour: a gem of brightness is hidden below.' },
      ]);
      t.answers(async () => 'LOOT | gem of brightness | - | 1');
      await t.run();
      expect((kinds(t) as { kind: string }[]).filter((i) => i.kind === 'loot')).toHaveLength(1);
    });

    it('writes a loot name the way the source does', async () => {
      const t = setup([{ id: 's1', text: "| Vault altar | *Hel's Coin* | Common |" }]);
      t.answers(async () => "LOOT | hel's coin | - | 1");
      await t.run();
      expect((kinds(t) as { name: string }[])[0]?.name).toBe("Hel's Coin");
    });

    it('does not put the DM’s own commentary on loot as its description', async () => {
      const text =
        'Wand of Binding: thematically perfect, the wand that helped seal the elemental.';
      const t = setup([{ id: 's1', text }]);
      t.answers(
        async () =>
          'LOOT | Wand of Binding | thematically perfect, the wand that helped seal the elemental | 1',
      );
      await t.run();
      expect(kinds(t)).toEqual([
        { kind: 'loot', name: 'Wand of Binding', description: '', quantity: 1 },
      ]);
    });

    it('does not make a handout of a title that is only a handout number', async () => {
      const t = setup([{ id: 's1', text: letter }]);
      const numbered = cut.replace('A warning', 'Party Handout 2');
      t.answers(async () => numbered);
      await t.run();
      expect(kinds(t)).toEqual([]);
    });

    it('still suggests what is new beside what is held', async () => {
      const t = setup([{ id: 's1', text: `${letter}\n2 brass lanterns\n1 rope` }]);
      t.store.heldHandouts.push({ title: 'Something else', body: null });
      t.store.heldLoot.push('rope');
      t.answers(async () => `${cut}\nLOOT | brass lanterns | - | 2\nLOOT | rope | - | 1`);
      await t.run();
      expect((kinds(t) as { kind: string }[]).map((i) => i.kind).sort()).toEqual([
        'handout',
        'loot',
      ]);
    });
  });

  it('drops loot whose name is not in the source', async () => {
    const t = setup([{ id: 's1', text: 'An empty room.' }]);
    t.answers(async () => 'LOOT | Vorpal sword | - | 1');
    await t.run();
    expect(kinds(t)).toEqual([]);
  });

  it('turns two sources that disagree into one question, and suggests neither as notes', async () => {
    const t = setup([
      { id: 's1', text: 'Aldric rules.' },
      { id: 's2', text: 'Mara rules.' },
    ]);
    t.answers(async (prompt) => {
      if (prompt.includes('CONFLICT')) return 'CONFLICT | 1 | 2 | who rules Greywick';
      return prompt.includes('Aldric')
        ? 'NOTE | Places | Greywick is ruled by Aldric. | Aldric rules'
        : 'NOTE | Places | Greywick is ruled by Mara. | Mara rules';
    });
    await t.run();
    expect(kinds(t)).toEqual([
      {
        kind: 'contradiction',
        section: 'Places',
        about: 'who rules Greywick',
        options: [
          { text: 'Greywick is ruled by Aldric.', sourceId: 's1' },
          { text: 'Greywick is ruled by Mara.', sourceId: 's2' },
        ],
      },
    ]);
    expect(t.store.items[0]?.sourceIds.sort()).toEqual(['s1', 's2']);
  });

  it('does not look for contradictions within a single source', async () => {
    const t = setup([{ id: 's1', text: 'Greywick is cursed.' }]);
    t.answers(async () => note);
    await t.run();
    expect(t.asked.some((p) => p.includes('CONFLICT'))).toBe(false);
  });

  it('keeps the notes when the answer about contradictions points at nothing', async () => {
    const t = setup([
      { id: 's1', text: 'Aldric rules.' },
      { id: 's2', text: 'Mara rules.' },
    ]);
    t.answers(async (prompt) => {
      if (prompt.includes('CONFLICT'))
        return 'CONFLICT | 1 | 99 | nonsense\nCONFLICT | 1 | 1 | itself';
      return prompt.includes('Aldric')
        ? 'NOTE | Places | Aldric rules. | x'
        : 'NOTE | Places | Mara rules. | x';
    });
    await t.run();
    expect(kinds(t).map((b) => b.kind)).toEqual(['notes']);
  });

  it('records the sources it read and tags what it suggests with the build', async () => {
    const t = setup([{ id: 's1', text: 'Greywick is cursed.' }]);
    t.answers(async () => note);
    await t.run();
    expect(t.store.buildSources).toEqual(['s1']);
    expect(t.store.items.length).toBeGreaterThan(0);
    expect(t.store.items.every((i) => i.buildId === 'b1')).toBe(true);
  });

  it('does nothing for a build that was cancelled before the job began', async () => {
    const t = setup([{ id: 's1', text: 'Greywick is cursed.' }]);
    t.store.build = null;
    await t.run();
    expect(t.asked).toEqual([]);
    expect(t.store.items).toEqual([]);
  });

  it('stops without writing when the build is cancelled while it reads', async () => {
    const t = setup([{ id: 's1', text: 'Greywick is cursed.\n\nThe lantern gleams.' }], 22);
    t.answers(async () => {
      t.store.build = null;
      return note;
    });
    await t.run();
    expect(t.asked).toHaveLength(1);
    expect(t.store.items).toEqual([]);
    expect(t.store.entries).toEqual([]);
    expect(t.store.sources.get('s1')?.builtHash).toBeNull();
  });
});

describe('after the build', () => {
  const run = async (afterCommit: (campaignId: string) => Promise<void>) => {
    const store = new MemoryLoreBuildStore();
    store.build = { status: 'queued', done: 0, total: 0 };
    const handler = createLoreBuildHandler({
      store,
      ask: async () => async () => 'NONE',
      afterCommit,
    });
    await handler.run(job);
    return store;
  };

  it('looks for links once the build is written', async () => {
    const seen: string[] = [];
    await run(async (campaignId) => void seen.push(campaignId));
    expect(seen).toEqual(['c1']);
  });

  it('stays done when looking for links fails', async () => {
    const store = await run(async () => {
      throw new Error('no links today');
    });
    expect(store.build?.status).toBe('done');
  });
});
