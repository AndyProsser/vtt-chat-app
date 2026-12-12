import {
  chatUtterances,
  mergeTimeline,
  mergeTranscripts,
  planChapters,
  type Recording,
  type RecordingEvent,
  type RecordsStore,
} from '@vtt-chat-app/ai';

type Chapters = ReturnType<typeof planChapters>;

/** How many sessions' chapter plans are kept. A campaign's History list shows a handful at a time. */
const KEEP = 32;

/**
 * The chapters of a session, as the worker cut them. Working them out needs the whole transcript, which is the
 * largest thing a session holds, and every player who opens the session asked for it again (24/7 review,
 * 2026-12-12). The plan only changes when the events or a track's transcript do, so it is kept, keyed by the
 * events and each track's `transcribedAt`; a reprocess or a new event gives a new key and a fresh plan.
 */
export class ChapterCache {
  private readonly plans = new Map<string, { key: string; chapters: Chapters }>();

  constructor(private readonly records: RecordsStore) {}

  async chapters(recording: Recording, events: RecordingEvent[]): Promise<Chapters> {
    const tracks = await this.records.listTracks(recording.id);
    const last = events.at(-1);
    const key = [
      recording.startedAt,
      events.length,
      last ? `${last.at}:${last.event}` : '',
      ...tracks.map((t) => `${t.id}:${t.private ? 'p' : ''}${t.transcribedAt ?? ''}`).sort(),
    ].join('|');
    const kept = this.plans.get(recording.id);
    if (kept?.key === key) {
      // Most recently used last, so the oldest is the one dropped.
      this.plans.delete(recording.id);
      this.plans.set(recording.id, kept);
      return kept.chapters;
    }
    const chapters = planChapters({
      events,
      startedAt: recording.startedAt,
      utterances: mergeTimeline(
        mergeTranscripts(await this.records.listTranscripts(recording.id)),
        chatUtterances(events, recording.startedAt),
      ),
    });
    this.plans.delete(recording.id);
    this.plans.set(recording.id, { key, chapters });
    while (this.plans.size > KEEP) this.plans.delete(this.plans.keys().next().value!);
    return chapters;
  }
}
