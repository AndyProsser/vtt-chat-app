import { randomUUID } from 'node:crypto';

import type pg from 'pg';

import type { PortraitLine } from './rules.js';
import type {
  NewPortraitLine,
  PortraitCharacter,
  PortraitStore,
  StoredStory,
  StoryFields,
} from './store.js';

type Row = Record<string, unknown>;

const toStory = (r: Row): StoredStory => ({
  characterId: r.character_id as string,
  story: r.story as StoryFields,
  hash: r.hash as string,
  readHash: r.read_hash as string,
  hooks: r.hooks as string[],
  thin: r.thin as boolean,
  nudgedAt: r.nudged_at === null ? null : Number(r.nudged_at),
  nudgedRecordingId: r.nudged_recording_id as string | null,
  featuredAt: r.featured_at === null ? null : Number(r.featured_at),
  featuredRecordingId: r.featured_recording_id as string | null,
});

const toLine = (r: Row): PortraitLine => ({
  id: r.id as string,
  characterId: r.character_id as string,
  text: r.text as string,
  source: r.source as PortraitLine['source'],
  edited: r.edited as boolean,
  removed: r.removed as boolean,
  approved: r.approved as boolean,
  sightings: r.sightings as number,
});

const LINES = `SELECT l.*, (SELECT count(*)::int FROM portrait_sightings s WHERE s.line_id = l.id) AS sightings
                 FROM portrait_lines l`;

export class PostgresPortraitStore implements PortraitStore {
  constructor(private readonly pool: pg.Pool) {}

  async campaignCharacters(campaignId: string): Promise<PortraitCharacter[]> {
    const { rows } = await this.pool.query<Row>(
      `SELECT id, user_id, name, race, class_name FROM characters WHERE campaign_id = $1 ORDER BY name, id`,
      [campaignId],
    );
    return rows.map((r) => ({
      id: r.id as string,
      userId: r.user_id as string,
      name: r.name as string,
      race: r.race as string | null,
      className: r.class_name as string | null,
    }));
  }

  async putStory(
    characterId: string,
    story: StoryFields,
    hash: string,
    at: number,
  ): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `INSERT INTO character_story (character_id, story, hash, updated_at) VALUES ($1, $2, $3, $4)
       ON CONFLICT (character_id) DO UPDATE SET story = $2, hash = $3, updated_at = $4
         WHERE character_story.hash <> $3`,
      [characterId, JSON.stringify(story), hash, at],
    );
    return rowCount === 1;
  }

  async getStory(characterId: string): Promise<StoredStory | undefined> {
    const { rows } = await this.pool.query<Row>(
      'SELECT * FROM character_story WHERE character_id = $1',
      [characterId],
    );
    return rows.map(toStory)[0];
  }

  async unreadStories(campaignId: string): Promise<StoredStory[]> {
    const { rows } = await this.pool.query<Row>(
      `SELECT s.* FROM character_story s JOIN characters c ON c.id = s.character_id
        WHERE c.campaign_id = $1 AND s.hash <> s.read_hash ORDER BY c.name, c.id`,
      [campaignId],
    );
    return rows.map(toStory);
  }

  async markRead(characterId: string, hash: string, hooks: string[], thin: boolean): Promise<void> {
    await this.pool.query(
      'UPDATE character_story SET read_hash = $2, hooks = $3, thin = $4 WHERE character_id = $1',
      [characterId, hash, JSON.stringify(hooks), thin],
    );
  }

  /** A character with no linked sheet has no row yet, and still takes turns. */
  private async mark(column: 'featured' | 'nudged', values: [string, string, number]) {
    await this.pool.query(
      `INSERT INTO character_story (character_id, ${column}_recording_id, ${column}_at, updated_at)
       VALUES ($1, $2, $3, $3)
       ON CONFLICT (character_id) DO UPDATE SET ${column}_recording_id = $2, ${column}_at = $3`,
      values,
    );
  }

  markFeatured = (characterId: string, recordingId: string, at: number) =>
    this.mark('featured', [characterId, recordingId, at]);
  markNudged = (characterId: string, recordingId: string, at: number) =>
    this.mark('nudged', [characterId, recordingId, at]);

  async lines(characterId: string): Promise<PortraitLine[]> {
    const { rows } = await this.pool.query<Row>(
      `${LINES} WHERE l.character_id = $1 ORDER BY l.created_at, l.id`,
      [characterId],
    );
    return rows.map(toLine);
  }

  async getLine(lineId: string): Promise<PortraitLine | undefined> {
    const { rows } = await this.pool.query<Row>(`${LINES} WHERE l.id = $1`, [lineId]);
    return rows.map(toLine)[0];
  }

  async addLine({ characterId, text, source, at }: NewPortraitLine): Promise<PortraitLine> {
    const id = randomUUID();
    await this.pool.query(
      `INSERT INTO portrait_lines (id, character_id, text, source, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $5)`,
      [id, characterId, text, source, at],
    );
    return {
      id,
      characterId,
      text,
      source,
      edited: false,
      removed: false,
      approved: false,
      sightings: 0,
    };
  }

  async editLine(lineId: string, text: string): Promise<void> {
    await this.pool.query('UPDATE portrait_lines SET text = $2, edited = true WHERE id = $1', [
      lineId,
      text,
    ]);
  }

  async approveLine(lineId: string): Promise<void> {
    await this.pool.query('UPDATE portrait_lines SET approved = true WHERE id = $1', [lineId]);
  }

  async removeLine(lineId: string): Promise<void> {
    await this.pool.query('UPDATE portrait_lines SET removed = true WHERE id = $1', [lineId]);
  }

  async replaceSheetLines(characterId: string, texts: readonly string[]): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `DELETE FROM portrait_lines WHERE character_id = $1 AND source = 'sheet' AND NOT approved AND NOT edited AND NOT removed`,
        [characterId],
      );
      const now = Date.now();
      // One millisecond apart, so they read back in the order they were written.
      for (const [i, text] of texts.entries())
        await client.query(
          `INSERT INTO portrait_lines (id, character_id, text, source, created_at, updated_at)
           VALUES ($1, $2, $3, 'sheet', $4, $4)`,
          [randomUUID(), characterId, text, now + i],
        );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async setSightings(recordingId: string, lineIds: readonly string[]): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM portrait_sightings WHERE recording_id = $1', [recordingId]);
      // Only lines still there: one removed with its character while the job ran is simply not counted.
      await client.query(
        `INSERT INTO portrait_sightings (line_id, recording_id)
         SELECT id, $1 FROM portrait_lines WHERE id = ANY ($2::uuid[])`,
        [recordingId, lineIds],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
