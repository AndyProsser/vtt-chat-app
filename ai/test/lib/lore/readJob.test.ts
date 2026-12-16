import { describe, expect, it, vi } from 'vitest';

import { createLoreReadHandler } from '../../../src/lib/lore/readJob.js';
import { MemoryLoreReadStore, type SourceFile } from '../../../src/lib/lore/readStore.js';
import type { Job } from '../../../src/types/index.js';

const job = { id: 'j', campaignId: 'c1' } as Job;
const file = (id: string, kind: SourceFile['kind']): SourceFile => ({
  id,
  kind,
  mediaId: `m-${id}`,
});

function setup(files: SourceFile[]) {
  const store = new MemoryLoreReadStore(files);
  const pdfText = vi.fn(async () => 'The harbour is cursed.');
  const docx = vi.fn(async () => 'Ma Tide runs the harbour.');
  const transcribe = vi.fn(async () => 'So, the harbour froze in June.');
  const handler = createLoreReadHandler({ store, pdfText, docxText: docx, transcribe });
  return { store, pdfText, docx, transcribe, run: () => handler.run(job), handler };
}

describe('the Lore Import read job', () => {
  it('turns a PDF and a Word file into text', async () => {
    const t = setup([file('a', 'pdf'), file('b', 'docx')]);
    await t.run();
    expect(t.store.results.get('a')).toEqual({ status: 'ready', text: 'The harbour is cursed.' });
    expect(t.store.results.get('b')).toEqual({
      status: 'ready',
      text: 'Ma Tide runs the harbour.',
    });
    expect(t.pdfText).toHaveBeenCalledWith('m-a');
  });

  it('says a PDF with only whitespace in it has no text', async () => {
    const t = setup([file('a', 'pdf')]);
    t.pdfText.mockResolvedValue(' \n\f  ');
    await t.run();
    expect(t.store.results.get('a')).toEqual({ status: 'no-text' });
  });

  it('says a picture has no text, without running anything', async () => {
    const t = setup([file('a', 'image')]);
    await t.run();
    expect(t.store.results.get('a')).toEqual({ status: 'no-text' });
    expect(t.pdfText).not.toHaveBeenCalled();
    expect(t.docx).not.toHaveBeenCalled();
  });

  it('marks a file that cannot be read as failed and still reads the next', async () => {
    const t = setup([file('a', 'pdf'), file('b', 'docx')]);
    t.pdfText.mockRejectedValue(new Error('encrypted'));
    await t.run();
    expect(t.store.results.get('a')).toEqual({ status: 'failed' });
    expect(t.store.results.get('b')?.status).toBe('ready');
  });

  it('does not bring back a source deleted while it was being read', async () => {
    const t = setup([file('a', 'pdf')]);
    t.pdfText.mockImplementation(async () => {
      t.store.remove('a');
      return 'late';
    });
    await t.run();
    expect(t.store.results.has('a')).toBe(false);
  });

  it('strips what Postgres cannot hold', async () => {
    const t = setup([file('a', 'pdf')]);
    t.pdfText.mockResolvedValue('salt\u0000 and iron');
    await t.run();
    expect(t.store.results.get('a')).toEqual({ status: 'ready', text: 'salt and iron' });
  });

  it('turns a narration into text', async () => {
    const t = setup([file('a', 'audio')]);
    await t.run();
    expect(t.store.results.get('a')).toEqual({
      status: 'ready',
      text: 'So, the harbour froze in June.',
    });
    expect(t.transcribe).toHaveBeenCalledWith('m-a');
  });

  // Failed, not no-text: a transcribed narration's audio is deleted, and "Whisper heard nothing" must not cost the DM
  // their recording (a wrong language, a remote that answers empty).
  it('treats a narration nothing was heard in as failed, so its audio is kept to try again', async () => {
    const t = setup([file('a', 'audio')]);
    t.transcribe.mockResolvedValue('');
    await t.run();
    expect(t.store.results.get('a')).toEqual({ status: 'failed' });
  });

  it('marks a narration that could not be transcribed as failed', async () => {
    const t = setup([file('a', 'audio')]);
    t.transcribe.mockRejectedValue(new Error('whisper is down'));
    await t.run();
    expect(t.store.results.get('a')).toEqual({ status: 'failed' });
  });

  it('asks for the campaign to be indexed once something has been read', async () => {
    const after = vi.fn(async () => undefined);
    const store = new MemoryLoreReadStore([file('a', 'pdf')]);
    const handler = createLoreReadHandler({
      store,
      pdfText: async () => 'words',
      docxText: async () => '',
      transcribe: async () => '',
      after,
    });
    await handler.run(job);
    expect(after).toHaveBeenCalledWith('c1');
  });

  it('marks what is still waiting as failed when the job is given up on', async () => {
    const t = setup([file('a', 'pdf')]);
    await t.handler.onGiveUp!(job, new Error('x'));
    expect(t.store.results.get('a')).toEqual({ status: 'failed' });
  });
});
