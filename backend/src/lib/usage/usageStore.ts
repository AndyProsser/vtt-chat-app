import { randomBytes } from 'node:crypto';

import type pg from 'pg';

/**
 * Where usage counters are kept (0.8.2, phase 2). A row is a count of one feature in one campaign on one day, and how
 * many different people used it. It holds no text, no name and no account; who was counted today is held as a salted
 * hash that is deleted, with its salt, when the day is over.
 */
export interface UsageRow {
  /** `YYYY-MM-DD`, UTC. */
  day: string;
  /** Null for a use that belongs to no campaign (signing in). */
  campaignId: string | null;
  feature: string;
  uses: number;
  people: number;
}

export interface UsageStore {
  /** Adds to a day's count: `uses` more uses by `people` people not counted before that day. */
  add(
    day: string,
    campaignId: string | null,
    feature: string,
    uses: number,
    people: number,
  ): Promise<void>;
  /** Which of these hashed people were not counted yet that day for that campaign and feature; they now are. */
  unseen(
    day: string,
    campaignId: string | null,
    feature: string,
    hashes: string[],
  ): Promise<string[]>;
  /** The day's random salt, made on first use. */
  salt(day: string): Promise<string>;
  /** Forgets who was counted, and the salt, of every day before `today`; deletes counts before `keepSince`. */
  closeDay(today: string, keepSince: string): Promise<void>;
  report(options: { since: string; campaignId?: string }): Promise<UsageRow[]>;
  clear(): Promise<void>;
}

const newSalt = (): string => randomBytes(16).toString('hex');
const NO_CAMPAIGN = '00000000-0000-0000-0000-000000000000';

/** In memory, for tests and for a server with no database. */
export class MemoryUsageStore implements UsageStore {
  private daily = new Map<string, UsageRow>();
  private seen = new Set<string>();
  private salts = new Map<string, string>();

  private key = (day: string, campaignId: string | null, feature: string) =>
    `${day}|${campaignId ?? NO_CAMPAIGN}|${feature}`;

  async add(day: string, campaignId: string | null, feature: string, uses: number, people: number) {
    const k = this.key(day, campaignId, feature);
    const row = this.daily.get(k) ?? { day, campaignId, feature, uses: 0, people: 0 };
    row.uses += uses;
    row.people += people;
    this.daily.set(k, row);
  }

  async unseen(day: string, campaignId: string | null, feature: string, hashes: string[]) {
    const fresh: string[] = [];
    for (const h of hashes) {
      const k = `${this.key(day, campaignId, feature)}|${h}`;
      if (this.seen.has(k)) continue;
      this.seen.add(k);
      fresh.push(h);
    }
    return fresh;
  }

  async salt(day: string) {
    let s = this.salts.get(day);
    if (s === undefined) {
      s = newSalt();
      this.salts.set(day, s);
    }
    return s;
  }

  async closeDay(today: string, keepSince: string) {
    for (const day of [...this.salts.keys()]) if (day < today) this.salts.delete(day);
    for (const k of [...this.seen]) if (k.slice(0, 10) < today) this.seen.delete(k);
    for (const [k, row] of [...this.daily]) if (row.day < keepSince) this.daily.delete(k);
  }

  async report({ since, campaignId }: { since: string; campaignId?: string }) {
    return [...this.daily.values()]
      .filter((r) => r.day >= since && (campaignId === undefined || r.campaignId === campaignId))
      .map((r) => ({ ...r }))
      .sort((a, b) => a.day.localeCompare(b.day) || a.feature.localeCompare(b.feature));
  }

  async clear() {
    this.daily.clear();
    this.seen.clear();
    this.salts.clear();
  }
}

const KEY = `(day, (coalesce(campaign_id, '${NO_CAMPAIGN}'::uuid)), feature)`;

export class PostgresUsageStore implements UsageStore {
  constructor(private readonly pool: pg.Pool) {}

  async add(day: string, campaignId: string | null, feature: string, uses: number, people: number) {
    await this.pool.query(
      `INSERT INTO usage_daily (day, campaign_id, feature, uses, people) VALUES ($1::date, $2, $3, $4, $5)
       ON CONFLICT ${KEY} DO UPDATE SET uses = usage_daily.uses + $4, people = usage_daily.people + $5`,
      [day, campaignId, feature, uses, people],
    );
  }

  async unseen(day: string, campaignId: string | null, feature: string, hashes: string[]) {
    if (hashes.length === 0) return [];
    const { rows } = await this.pool.query<{ person: string }>(
      `INSERT INTO usage_seen (day, campaign_id, feature, person)
         SELECT $1::date, $2, $3, h FROM unnest($4::text[]) AS h
       ON CONFLICT (day, (coalesce(campaign_id, '${NO_CAMPAIGN}'::uuid)), feature, person) DO NOTHING
       RETURNING person`,
      [day, campaignId, feature, hashes],
    );
    return rows.map((r) => r.person);
  }

  async salt(day: string) {
    const { rows } = await this.pool.query<{ salt: string }>(
      `INSERT INTO usage_salt (day, salt) VALUES ($1::date, $2)
       ON CONFLICT (day) DO UPDATE SET day = usage_salt.day RETURNING salt`,
      [day, newSalt()],
    );
    return rows[0]!.salt;
  }

  async closeDay(today: string, keepSince: string) {
    await this.pool.query('DELETE FROM usage_seen WHERE day < $1::date', [today]);
    await this.pool.query('DELETE FROM usage_salt WHERE day < $1::date', [today]);
    await this.pool.query('DELETE FROM usage_daily WHERE day < $1::date', [keepSince]);
  }

  async report({ since, campaignId }: { since: string; campaignId?: string }) {
    const { rows } = await this.pool.query<{
      day: string;
      campaign_id: string | null;
      feature: string;
      uses: number;
      people: number;
    }>(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, campaign_id, feature, uses, people FROM usage_daily
        WHERE day >= $1::date AND ($2::uuid IS NULL OR campaign_id = $2)
        ORDER BY day, feature`,
      [since, campaignId ?? null],
    );
    return rows.map((r) => ({
      day: r.day,
      campaignId: r.campaign_id,
      feature: r.feature,
      uses: r.uses,
      people: r.people,
    }));
  }

  async clear() {
    await this.pool.query('TRUNCATE usage_daily, usage_seen, usage_salt');
  }
}
