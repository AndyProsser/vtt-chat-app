// Recall spike: read-only export of one campaign's text into fixtures/passages.jsonl (design: "Indexing").
// Throwaway. Env: SOURCE_DATABASE_URL (the real database; the session is forced read-only), CAMPAIGN (name).
// `--scale N` also writes passages-N.jsonl: N copies with sessions renumbered and memory names swapped, for timing.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import pg from 'pg';
import { chunkMarkdown, chunkTranscript, type Line } from './chunk.ts';

export type SourceType = 'transcript' | 'notes' | 'dm-summary' | 'dm-notes' | 'handout' | 'chat';
export interface Passage {
  id: string;
  sessionNo: number;
  sourceType: SourceType;
  ref: string;
  text: string;
}

const hms = (ms: number): string => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

async function main(): Promise<void> {
  const url = process.env.SOURCE_DATABASE_URL;
  const campaign = process.env.CAMPAIGN;
  if (!url || !campaign) throw new Error('set SOURCE_DATABASE_URL and CAMPAIGN');
  const scaleArg = process.argv.indexOf('--scale');
  const scales = scaleArg > 0 ? process.argv.slice(scaleArg + 1).map(Number) : [];

  const db = new pg.Client({
    connectionString: url,
    options: '-c default_transaction_read_only=on',
  });
  await db.connect();
  const q = async <T>(sql: string, args: unknown[] = []): Promise<T[]> =>
    (await db.query(sql, args)).rows as T[];

  const [c] = await q<{ id: string }>('SELECT id FROM campaigns WHERE name = $1', [campaign]);
  if (!c) throw new Error(`no campaign named ${campaign}`);
  const recs = await q<{ id: string; started_at: string }>(
    'SELECT id, started_at FROM recordings WHERE campaign_id = $1 ORDER BY started_at',
    [c.id],
  );
  const sessionOf = (at: number): number => recs.filter((r) => Number(r.started_at) <= at).length;
  const out: Passage[] = [];
  const add = (p: Omit<Passage, 'id'>): void => {
    out.push({ id: `p${out.length}`, ...p });
  };

  let exportedSegments = 0;
  for (const [i, r] of recs.entries()) {
    const no = i + 1;
    const lines = await q<{ speaker: string; start: string; text: string }>(
      `SELECT t.speaker_name AS speaker, t.start_offset_ms + s.start_ms AS start, s.text
         FROM transcript_segments s JOIN recording_tracks t ON t.id = s.track_id
        WHERE t.recording_id = $1 AND NOT t.private`,
      [r.id],
    );
    exportedSegments += lines.length;
    const asLines: Line[] = lines.map((l) => ({
      speaker: l.speaker,
      startMs: Number(l.start),
      text: l.text,
    }));
    for (const w of chunkTranscript(asLines))
      add({
        sessionNo: no,
        sourceType: 'transcript',
        ref: `S${no} · ${hms(w.startMs)}`,
        text: w.text,
      });

    for (const s of await q<{ kind: string; text: string }>(
      `SELECT kind, text FROM summaries WHERE recording_id = $1 AND kind IN ('notes', 'dm-only') AND subject = ''`,
      [r.id],
    )) {
      const type: SourceType = s.kind === 'notes' ? 'notes' : 'dm-summary';
      for (const ch of chunkMarkdown(s.text))
        add({
          sessionNo: no,
          sourceType: type,
          ref: `S${no} · ${type}${ch.heading ? ` · ${ch.heading}` : ''}`,
          text: ch.text,
        });
    }
  }

  // Privacy self-check (plan Review Focus 1): nothing from a private track, no whisper.
  const recIds = recs.map((r) => r.id);
  const [tot] = await q<{ all: string; priv: string }>(
    `SELECT count(*) AS all, count(*) FILTER (WHERE t.private) AS priv
       FROM transcript_segments s JOIN recording_tracks t ON t.id = s.track_id WHERE t.recording_id = ANY($1)`,
    [recIds],
  );
  if (exportedSegments !== Number(tot.all) - Number(tot.priv))
    throw new Error(
      `privacy check: exported ${exportedSegments} segments, expected ${Number(tot.all) - Number(tot.priv)}`,
    );

  const [notes] = await q<{ body: string }>('SELECT body FROM gm_notes WHERE campaign_id = $1', [
    c.id,
  ]);
  if (notes?.body)
    for (const ch of chunkMarkdown(notes.body))
      add({
        sessionNo: 0,
        sourceType: 'dm-notes',
        ref: `DM Notes${ch.heading ? ` · ${ch.heading}` : ''}`,
        text: ch.text,
      });

  for (const h of await q<{
    title: string;
    body: string | null;
    tags: string[];
    created_at: string;
  }>('SELECT title, body, tags, created_at FROM handouts WHERE campaign_id = $1', [c.id])) {
    const tags = h.tags.length ? `\n${h.tags.map((t) => `#${t}`).join(' ')}` : '';
    add({
      sessionNo: sessionOf(Number(h.created_at)),
      sourceType: 'handout',
      ref: `handout · ${h.title}`,
      text: `${h.title}\n${h.body ?? ''}${tags}`.trim(),
    });
  }

  const chat = await q<{
    sender_name: string;
    speaker: string | null;
    text: string;
    at: string;
    recipient_id: string | null;
  }>(
    'SELECT sender_name, speaker, text, at, recipient_id FROM chat_messages WHERE campaign_id = $1 AND recipient_id IS NULL ORDER BY at',
    [c.id],
  );
  if (chat.some((m) => m.recipient_id !== null))
    throw new Error('privacy check: a whisper was selected');
  // Short messages grouped by minute (design: "per message, short ones grouped by minute").
  let group: typeof chat = [];
  const flushChat = (): void => {
    if (group.length === 0) return;
    const at = Number(group[0].at);
    add({
      sessionNo: sessionOf(at),
      sourceType: 'chat',
      ref: `chat · ${new Date(at).toISOString().slice(0, 16)}`,
      text: group.map((m) => `${m.speaker ?? m.sender_name}: ${m.text}`).join('\n'),
    });
    group = [];
  };
  for (const m of chat) {
    if (
      group.length > 0 &&
      Math.floor(Number(m.at) / 60000) !== Math.floor(Number(group[0].at) / 60000)
    )
      flushChat();
    group.push(m);
  }
  flushChat();

  mkdirSync('fixtures', { recursive: true });
  writeFileSync('fixtures/passages.jsonl', out.map((p) => JSON.stringify(p)).join('\n') + '\n');
  const counts: Record<string, number> = {};
  for (const p of out) counts[p.sourceType] = (counts[p.sourceType] ?? 0) + 1;
  console.log(
    `passages: ${out.length}`,
    counts,
    `segments: ${exportedSegments} (private skipped: ${tot.priv})`,
  );

  if (scales.length) {
    const mem = await q<{ name: string; aliases: string[] }>(
      'SELECT name, aliases FROM campaign_memory WHERE campaign_id = $1',
      [c.id],
    );
    const names = [
      ...new Set(mem.flatMap((m) => [m.name, ...m.aliases]).filter((n) => n.length >= 3)),
    ].sort((a, b) => b.length - a.length);
    const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = names.length ? new RegExp(`\\b(${names.map(esc).join('|')})\\b`, 'g') : null;
    const maxNo = Math.max(1, ...out.map((p) => p.sessionNo));
    for (const n of scales) {
      const copies: Passage[] = [];
      for (let k = 0; k < n; k++)
        for (const p of out)
          copies.push({
            ...p,
            id: `c${k}-${p.id}`,
            sessionNo: p.sessionNo + k * maxNo,
            text: k === 0 || !re ? p.text : p.text.replace(re, (m) => fakeName(m, k)),
          });
      writeFileSync(
        `fixtures/passages-${n}.jsonl`,
        copies.map((p) => JSON.stringify(p)).join('\n') + '\n',
      );
      console.log(`passages-${n}: ${copies.length} (${names.length} names swapped per copy)`);
    }
  }
  await db.end();
}

const SYL = [
  'ka',
  'ren',
  'do',
  'mir',
  'tha',
  'vel',
  'os',
  'bri',
  'lun',
  'gar',
  'sef',
  'ul',
  'ni',
  'cor',
  'ash',
  'ty',
];
function fakeName(name: string, copy: number): string {
  const h = createHash('sha1').update(`${name}#${copy}`).digest();
  const s = [0, 1, 2].map((i) => SYL[h[i] % SYL.length]).join('');
  return s[0].toUpperCase() + s.slice(1);
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
