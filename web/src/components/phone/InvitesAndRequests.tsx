import { Flex, Heading } from '@radix-ui/themes';

import { InviteScreen } from './InviteScreen.js';
import { JoinRequestsScreen } from './JoinRequestsScreen.js';

/** The DM's two ways of letting people in, on one page as on the desktop: requests to answer, then an invite to send. */
export function InvitesAndRequests({ campaignId }: { campaignId: string }) {
  return (
    <Flex direction="column" gap="5">
      <section aria-label="Join requests">
        <Heading size="4" as="h3" mb="2">
          Join requests
        </Heading>
        <JoinRequestsScreen campaignId={campaignId} />
      </section>
      <section aria-label="Invite players">
        <Heading size="4" as="h3" mb="2">
          Invite players
        </Heading>
        <InviteScreen campaignId={campaignId} />
      </section>
    </Flex>
  );
}
