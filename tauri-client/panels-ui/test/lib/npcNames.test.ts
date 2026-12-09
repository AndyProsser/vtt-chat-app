import { beforeEach, describe, expect, it } from 'vitest';

import {
  forgetNpc,
  loadNpcNames,
  npcNameSuggestions,
  rememberNpc,
  withPeopleMet,
  type NpcName,
} from '../../src/lib/npcNames.js';

beforeEach(() => localStorage.clear());

describe('the remembered NPC names', () => {
  it('remembers a name per table, most recent first, with the language last used', () => {
    rememberNpc('t1', 'Mother Tidewarden', undefined, 1);
    rememberNpc('t1', 'Gary the Grumpy Gnome', 'gnomish', 2);
    rememberNpc('t2', 'Someone Else', undefined, 3);
    expect(loadNpcNames('t1').map((n) => [n.name, n.lang])).toEqual([
      ['Gary the Grumpy Gnome', 'gnomish'],
      ['Mother Tidewarden', undefined],
    ]);
    expect(loadNpcNames('t2').map((n) => n.name)).toEqual(['Someone Else']);
  });
  it('keeps one entry per name whatever its case, moved to the front with the newest spelling', () => {
    rememberNpc('t', 'gary', undefined, 1);
    rememberNpc('t', 'Pete', undefined, 2);
    rememberNpc('t', 'Gary', 'gnomish', 3);
    expect(loadNpcNames('t').map((n) => n.name)).toEqual(['Gary', 'Pete']);
  });
  it('keeps the language when an action line (which has none) names the character again', () => {
    rememberNpc('t', 'Gary', 'gnomish', 1);
    rememberNpc('t', 'Gary', undefined, 2);
    expect(loadNpcNames('t')[0]?.lang).toBe('gnomish');
  });
  it('forgets one name and leaves the rest, and holds at most 100 per table', () => {
    for (let i = 0; i < 105; i += 1) rememberNpc('t', `Npc ${i}`, undefined, i);
    expect(loadNpcNames('t')).toHaveLength(100);
    expect(loadNpcNames('t')[0]?.name).toBe('Npc 104');
    expect(loadNpcNames('t').some((n) => n.name === 'Npc 0')).toBe(false);
    forgetNpc('t', 'npc 104');
    expect(loadNpcNames('t')[0]?.name).toBe('Npc 103');
    expect(loadNpcNames('t')).toHaveLength(99);
  });
  it('survives junk in storage, and ignores a blank name', () => {
    localStorage.setItem('vtt.npcNames.t', '{not json');
    expect(loadNpcNames('t')).toEqual([]);
    localStorage.setItem(
      'vtt.npcNames.t',
      JSON.stringify([{ nope: 1 }, 'x', { name: 'Ok', at: 1 }]),
    );
    expect(loadNpcNames('t').map((n) => n.name)).toEqual(['Ok']);
    rememberNpc('t', '   ', undefined, 1);
    expect(loadNpcNames('t').map((n) => n.name)).toEqual(['Ok']);
  });
});

describe('suggesting names while typing /npc', () => {
  const names: NpcName[] = [
    { name: 'Gary the Grumpy Gnome', lang: 'gnomish', at: 3 },
    { name: 'Mother Tidewarden', at: 2 },
    { name: 'Gribbit', lang: 'goblin', at: 1 },
  ];
  const inserts = (input: string) => npcNameSuggestions(input, names).map((s) => s.insert);

  it('offers the recent names as soon as /npc and a space are typed', () => {
    expect(inserts('/npc ')).toEqual([
      '/npc-say Gnomish Gary the Grumpy Gnome "',
      '/npc-say Mother Tidewarden "',
      '/npc-say Goblin Gribbit "',
    ]);
  });
  it('narrows by what is typed, from the start of the name, in any case', () => {
    expect(inserts('/npc gr')).toEqual(['/npc-say Goblin Gribbit "']);
    expect(inserts('/npc G')).toEqual([
      '/npc-say Gnomish Gary the Grumpy Gnome "',
      '/npc-say Goblin Gribbit "',
    ]);
    expect(inserts('/npc zzz')).toEqual([]);
  });
  it('keeps a language the DM already typed, and does not add the remembered one over it', () => {
    expect(inserts('/npc Elvish ')).toEqual([
      '/npc-say Elvish Gary the Grumpy Gnome "',
      '/npc-say Elvish Mother Tidewarden "',
      '/npc-say Elvish Gribbit "',
    ]);
    expect(inserts('/npc deep speech g')).toEqual([
      '/npc-say deep speech Gary the Grumpy Gnome "',
      '/npc-say deep speech Gribbit "',
    ]);
  });
  it('after /npc do, offers the names for an action, with no language', () => {
    expect(inserts('/npc do ')).toEqual([
      '/npc-do Gary the Grumpy Gnome "',
      '/npc-do Mother Tidewarden "',
      '/npc-do Gribbit "',
    ]);
    expect(inserts('/npc do mo')).toEqual(['/npc-do Mother Tidewarden "']);
  });
  it('says nothing once the words have begun, for another command, or with no space after /npc', () => {
    expect(inserts('/npc Gary "Hello')).toEqual([]);
    expect(inserts('/say gary')).toEqual([]);
    expect(inserts('/npc')).toEqual([]);
    expect(inserts('hello')).toEqual([]);
  });
  it('tells each name to forget when its X is pressed, and shows at most eight', () => {
    expect(npcNameSuggestions('/npc ', names)[0]?.forget).toBe('Gary the Grumpy Gnome');
    const many = Array.from({ length: 20 }, (_, i) => ({ name: `Npc ${i}`, at: i }));
    expect(npcNameSuggestions('/npc ', many)).toHaveLength(8);
  });
});

describe('the people the campaign has met', () => {
  const spoken: NpcName[] = [{ name: 'Gary', lang: 'gnomish', at: 5 }];
  it('adds each person once, after the names already spoken as, whatever their case', () => {
    const all = withPeopleMet(spoken, [
      'Osric Fennwater',
      'gary',
      'Mabel Thrupp',
      'Osric Fennwater',
    ]);
    expect(all.map((n) => n.name)).toEqual(['Gary', 'Mabel Thrupp', 'Osric Fennwater']);
    expect(all[0]).toBe(spoken[0]);
  });
  it('offers them while /npc is typed, without an X (there is nothing local to forget)', () => {
    const all = withPeopleMet(spoken, ['Osric Fennwater']);
    const found = npcNameSuggestions('/npc Os', all);
    expect(found).toEqual([
      {
        label: 'Osric Fennwater',
        insert: '/npc-say Osric Fennwater "',
        description: 'Met in a session',
      },
    ]);
    expect(npcNameSuggestions('/npc G', all)[0]).toHaveProperty('forget', 'Gary');
  });
});
