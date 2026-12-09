/**
 * Recall's passages (0.8.0): campaign text cut into short pieces, each findable on its own. ~200 words is what the
 * spike used; transcript windows repeat one utterance so a moment split across two windows is in both.
 */

export interface TranscriptLine {
  trackId: string;
  speaker: string;
  startMs: number;
  text: string;
}

const wordCount = (s: string): number => s.split(/\s+/).filter(Boolean).length;

/** Merged dialogue windows of about `targetWords`, cut on an utterance boundary, in time order. */
export function chunkTranscript(
  lines: TranscriptLine[],
  targetWords = 200,
): { startMs: number; text: string; trackIds: string[] }[] {
  const sorted = lines.filter((l) => l.text.trim() !== '').sort((a, b) => a.startMs - b.startMs);
  const out: { startMs: number; text: string; trackIds: string[] }[] = [];
  let window: TranscriptLine[] = [];
  let words = 0;
  const render = (w: TranscriptLine[]) => ({
    startMs: w[0]!.startMs,
    text: w.map((l) => `${l.speaker}: ${l.text.trim()}`).join('\n'),
    trackIds: [...new Set(w.map((l) => l.trackId))],
  });
  for (const line of sorted) {
    window.push(line);
    words += wordCount(line.text);
    if (words >= targetWords) {
      out.push(render(window));
      const last = window[window.length - 1]!;
      window = [last];
      words = wordCount(last.text);
    }
  }
  // The carried-over utterance alone is already in the last window.
  if (window.length > 0 && (out.length === 0 || window.length > 1)) out.push(render(window));
  return out;
}

/** One chunk per `#`–`###` section; a section over `maxWords` is split at paragraph boundaries. */
export function chunkMarkdown(md: string, maxWords = 300): { heading: string; text: string }[] {
  const out: { heading: string; text: string }[] = [];
  let heading = '';
  let body: string[] = [];
  const flush = (): void => {
    const paras = body
      .join('\n')
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);
    let current: string[] = [];
    let words = 0;
    for (const p of paras) {
      if (words > 0 && words + wordCount(p) > maxWords) {
        out.push({ heading, text: current.join('\n\n') });
        current = [];
        words = 0;
      }
      current.push(p);
      words += wordCount(p);
    }
    if (current.length > 0) out.push({ heading, text: current.join('\n\n') });
    body = [];
  };
  for (const line of md.split('\n')) {
    const m = /^#{1,3}\s+(.*)$/.exec(line);
    if (m) {
      flush();
      heading = m[1]!.trim();
    } else body.push(line);
  }
  flush();
  return out;
}

export interface ChatLine {
  id: string;
  at: number;
  name: string;
  text: string;
  /** The recording the line was sent during, and how far into it (0.8.2): a search hit can then open that session. */
  recordingId?: string | null;
  atMs?: number | null;
}

/** Table chat grouped by minute (short lines are poor passages alone). Whispers never reach here. */
export function chunkChat(messages: ChatLine[]): {
  at: number;
  ids: string[];
  text: string;
  recordingId: string | null;
  atMs: number | null;
}[] {
  const out: ReturnType<typeof chunkChat> = [];
  for (const m of [...messages].sort((a, b) => a.at - b.at)) {
    const last = out.at(-1);
    // One passage never spans two sessions: a line from another recording starts its own.
    if (
      last &&
      Math.floor(last.at / 60_000) === Math.floor(m.at / 60_000) &&
      last.recordingId === (m.recordingId ?? null)
    ) {
      last.ids.push(m.id);
      last.text += `\n${m.name}: ${m.text}`;
    } else
      out.push({
        at: m.at,
        ids: [m.id],
        text: `${m.name}: ${m.text}`,
        recordingId: m.recordingId ?? null,
        atMs: m.atMs ?? null,
      });
  }
  return out;
}
