import { buildEarlierLinks, withEarlierLinks } from '../earlierLinks.js';
import type { MemoryEntry, StoredRelation } from '../memory.js';
import type { RecordsStore } from './recordsStore.js';

/** What a summary says when its stretch of the recording held no speech or chat: no model wrote it. */
export const NO_SPEECH_TEXT = 'No speech or typed chat was detected in this recording.';

/**
 * Puts the "From earlier sessions" section into a processed session's DM brief (0.8.4). Reads the brief and the
 * scribe's notes as stored, so it never takes notes again or calls a model; a brief that is missing, or says the
 * session had no speech, is left alone. Returns how many entries it listed.
 */
export async function addEarlierLinksToBrief(
  records: Pick<
    RecordsStore,
    'getSummary' | 'putSummary' | 'listMemory' | 'listMemoryRelations' | 'listRecordingsForCampaign'
  >,
  input: {
    recordingId: string;
    campaignId: string;
    /** The brief's subject in the plan. */
    subject: string;
    /** Memory and its links as they were before this session taught them anything. */
    known: readonly MemoryEntry[];
    knownRelations: readonly StoredRelation[];
  },
): Promise<number> {
  const brief = await records.getSummary(input.recordingId, 'dm-only', input.subject);
  const notes = await records.getSummary(input.recordingId, 'notes', '');
  if (!brief || !notes || brief.text === NO_SPEECH_TEXT) return 0;
  const [all, relations, recordings] = await Promise.all([
    records.listMemory(input.campaignId),
    records.listMemoryRelations(input.campaignId),
    records.listRecordingsForCampaign(input.campaignId),
  ]);
  const section = buildEarlierLinks({
    known: input.known,
    all,
    relations,
    relationsBefore: new Set(input.knownRelations.map((r) => `${r.fromId}|${r.toId}`)),
    notes: notes.text,
    recordingId: input.recordingId,
    startedAt: new Map(recordings.map((r) => [r.id, r.startedAt])),
  });
  const text = withEarlierLinks(brief.text, section);
  if (text !== brief.text) await records.putSummary({ ...brief, text });
  return section === '' ? 0 : section.split('\n').filter((l) => l.startsWith('- ')).length;
}
