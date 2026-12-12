import type pg from 'pg';

/**
 * The durable half of the start-cue acknowledgement (ackStore.ts): who heard each recording's cue, for the life of
 * the recording. The capture gate reads it, so a server restart does not forget who agreed to be recorded.
 */
export interface ConsentStore {
  add(recordingId: string, userId: string, at: number): Promise<void>;
  listeners(recordingId: string): Promise<string[]>;
}

export class MemoryConsentStore implements ConsentStore {
  private readonly rows = new Map<string, Set<string>>();

  async add(recordingId: string, userId: string): Promise<void> {
    const set = this.rows.get(recordingId) ?? new Set<string>();
    set.add(userId);
    this.rows.set(recordingId, set);
  }

  async listeners(recordingId: string): Promise<string[]> {
    return [...(this.rows.get(recordingId) ?? [])];
  }
}

export class PostgresConsentStore implements ConsentStore {
  constructor(private readonly pool: pg.Pool) {}

  async add(recordingId: string, userId: string, at: number): Promise<void> {
    await this.pool.query(
      `INSERT INTO recording_consents (recording_id, user_id, heard_at) VALUES ($1, $2, $3)
       ON CONFLICT (recording_id, user_id) DO NOTHING`,
      [recordingId, userId, at],
    );
  }

  async listeners(recordingId: string): Promise<string[]> {
    const { rows } = await this.pool.query<{ user_id: string }>(
      'SELECT user_id FROM recording_consents WHERE recording_id = $1',
      [recordingId],
    );
    return rows.map((r) => r.user_id);
  }
}
