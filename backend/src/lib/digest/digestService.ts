import type { RecordsStore } from '@vtt-chat-app/ai';

import type { Store } from '../store/store.js';
import { lastSlot } from './digestSchedule.js';

/** What one table contributes to a person's digest: counts, never any text. */
export interface DigestTable {
  name: string;
  chat: number;
  sessions: number;
  summaries: number;
}
export interface DigestContent {
  tables: DigestTable[];
}

export interface DigestDeps {
  store: Store;
  records: RecordsStore;
  /** Sends one digest; throws if the mail could not go (the account is then tried again next time). */
  send: (to: string, digest: DigestContent) => Promise<void>;
  now?: () => number;
  /** 0 (Sunday) to 6, and 0 to 23, in the server's time zone. */
  day: number;
  hour: number;
  log?: (line: string) => void;
}

/**
 * The weekly email digest (protocol 5 row 14). Run on a timer: each account that opted in and has not been considered since
 * the latest slot gets one email of **counts** (new chat lines, sessions recorded, summaries ready, per table) covering the
 * time since its last digest, and nothing at all if nothing is new. An account is marked considered whether or not anything
 * was sent, so a restart cannot send twice; a failed send leaves it unmarked and it is tried again on the next tick.
 */
export class DigestService {
  constructor(private readonly deps: DigestDeps) {}

  async run(): Promise<void> {
    const now = (this.deps.now ?? Date.now)();
    const slot = lastSlot(now, this.deps.day, this.deps.hour);
    for (const listed of await this.deps.store.listUsers()) {
      if (!listed.emailDigest || (listed.lastDigestAt ?? 0) >= slot) continue;
      try {
        // The list may be minutes old by this account's turn: read it again, so an opt-out or a deletion in between is honoured.
        const user = await this.deps.store.getUser(listed.id);
        if (!user?.emailDigest || (user.lastDigestAt ?? 0) >= slot) continue;
        const tables = await this.tablesFor(user.id, user.lastDigestAt ?? slot - 7 * 86_400_000);
        if (tables.length > 0) await this.deps.send(user.email, { tables });
        // Only the one column: writing the whole account back could undo a change made meanwhile.
        await this.deps.store.setLastDigestAt(user.id, now);
      } catch (error) {
        // Never the address or the counts: just that one failed.
        (this.deps.log ?? console.warn)(
          `[backend] the weekly digest could not be sent to one account: ${error instanceof Error ? error.message : 'unknown error'}`,
        );
      }
    }
  }

  private async tablesFor(userId: string, since: number): Promise<DigestTable[]> {
    const { store, records } = this.deps;
    const out: DigestTable[] = [];
    for (const membership of await store.listMembershipsForUser(userId)) {
      const campaign = await store.getCampaign(membership.campaignId);
      if (!campaign) continue;
      const unread = await store.countUnreadChat(campaign.id, userId, since);
      const recordings = await records.listRecordingsForCampaign(campaign.id);
      const sessions = recordings.filter((r) => r.startedAt > since).length;
      let summaries = 0;
      for (const r of recordings) {
        if (r.status !== 'processed') continue;
        const made = await records.listSummaries(r.id);
        if (made.some((s) => s.createdAt > since)) summaries += 1;
      }
      const chat = unread.chat + unread.whispers;
      if (chat + sessions + summaries > 0)
        out.push({ name: campaign.name, chat, sessions, summaries });
    }
    return out;
  }
}
