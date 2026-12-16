/** The sources waiting to be turned into text, and where the text goes. */
import { createHash } from 'node:crypto';

import type pg from 'pg';

export interface SourceFile {
  id: string;
  kind: 'docx' | 'pdf' | 'image' | 'audio';
  mediaId: string | null;
}

export type ReadResult = { status: 'ready'; text: string } | { status: 'no-text' | 'failed' };

export interface LoreReadStore {
  /** This campaign's sources still marked `reading`, oldest first. */
  waiting(campaignId: string): Promise<SourceFile[]>;
  /** Records what reading a source gave, only if it is still there and still waiting. False when it is not. */
  finish(id: string, result: ReadResult): Promise<boolean>;
}

export class MemoryLoreReadStore implements LoreReadStore {
  readonly results = new Map<string, ReadResult>();
  private readonly files: Map<string, SourceFile>;
  constructor(files: readonly SourceFile[]) {
    this.files = new Map(files.map((f) => [f.id, f]));
  }
  remove(id: string): void {
    this.files.delete(id);
  }
  async waiting(): Promise<SourceFile[]> {
    return [...this.files.values()];
  }
  async finish(id: string, result: ReadResult): Promise<boolean> {
    if (!this.files.delete(id)) return false;
    this.results.set(id, result);
    return true;
  }
}

export class PostgresLoreReadStore implements LoreReadStore {
  constructor(private readonly pool: pg.Pool) {}

  async waiting(campaignId: string): Promise<SourceFile[]> {
    const { rows } = await this.pool.query<SourceFile>(
      `SELECT id, kind, media_id AS "mediaId" FROM lore_sources
        WHERE campaign_id = $1 AND status = 'reading' ORDER BY created_at, id`,
      [campaignId],
    );
    return rows;
  }

  async finish(id: string, result: ReadResult): Promise<boolean> {
    const text = result.status === 'ready' ? result.text : null;
    // A source with no text keeps the hash of its bytes, which is what a build compares.
    const hash = text === null ? null : createHash('sha256').update(text).digest('hex');
    const done = await this.pool.query(
      `UPDATE lore_sources
          SET status = $2, text = $3, content_hash = COALESCE($4, content_hash), updated_at = $5
        WHERE id = $1 AND status = 'reading'`,
      [id, result.status, text, hash, Date.now()],
    );
    return (done.rowCount ?? 0) > 0;
  }
}
