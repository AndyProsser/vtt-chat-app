import type { LoreReadyContent } from '../mail/loreMail.js';
import type { Store } from '../store/store.js';
import type { LoreStore } from './loreStore.js';

export interface LoreReadyMailerDeps {
  store: Store;
  lore: LoreStore;
  /** Absent when the server has no mail set up: finished builds are then marked as told, not saved up. */
  send?: (to: string, content: LoreReadyContent) => Promise<void>;
  log?: (line: string) => void;
}

/**
 * Tells a campaign's DM, once, that a Lore Import build has ended (0.9.1). A build is handed out exactly once, so a
 * send that fails is logged and not retried: it is a courtesy, and the app itself shows the result.
 */
export class LoreReadyMailer {
  constructor(private readonly deps: LoreReadyMailerDeps) {}

  async run(): Promise<void> {
    const { store, lore, send } = this.deps;
    const log = this.deps.log ?? ((line: string) => console.warn(line));
    const finished = await lore.takeFinishedBuilds();
    if (!send) return;
    for (const build of finished) {
      try {
        const [campaign, members, waiting] = await Promise.all([
          store.getCampaign(build.campaignId),
          store.listMemberships(build.campaignId),
          lore.listItems(build.campaignId, 'waiting'),
        ]);
        if (!campaign) continue;
        for (const m of members.filter((x) => x.role === 'dm')) {
          const user = await store.getUser(m.userId);
          if (user)
            await send(user.email, {
              campaignName: campaign.name,
              status: build.status,
              waiting: waiting.length,
            });
        }
      } catch (error) {
        // Never the address: just that one could not be sent.
        log(
          `[backend] a Lore Import email could not be sent: ${error instanceof Error ? 'send failed' : 'unknown error'}`,
        );
      }
    }
  }
}
