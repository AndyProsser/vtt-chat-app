import { Card, Flex, Text } from '@radix-ui/themes';
import { plainPreview } from '@vtt-chat-app/shared';
import { Icon } from '@vtt-chat-app/ui-kit';

import { useLoad } from '../../hooks/useLoad.js';
import { handoutExists } from '../../lib/phone/phoneApi.js';
import { usePhoneStore } from '../../lib/phone/phoneStore.js';
import type { WhisperCard } from '../../types/phone.js';

/**
 * The handout a whisper carries (the welcome): its title and the start of the note; a tap opens the handout. Once it
 * is deleted the card still says what it was, plainly "no longer available", and opens nothing.
 */
export function WhisperHandoutCard({
  campaignId,
  card,
}: {
  campaignId: string;
  card: WhisperCard;
}) {
  const openHandout = usePhoneStore((s) => s.openHandout);
  const handoutsRev = usePhoneStore((s) => s.handoutsRev);
  const { data: there } = useLoad(
    () => handoutExists(campaignId, card.handoutId),
    `${campaignId}:${card.handoutId}:${handoutsRev}`,
  );
  const gone = there === false;
  const preview = card.excerpt ? plainPreview(card.excerpt) : '';
  const body = (
    <Flex direction="column" gap="1">
      <Flex gap="2" align="center">
        <Icon name="handouts" size={16} />
        <Text weight="medium" size="2">
          {card.title}
        </Text>
      </Flex>
      {gone ? (
        <Text size="1" color="gray">
          This handout is no longer available.
        </Text>
      ) : (
        preview && (
          <Text size="1" color="gray" className="phone-clamp">
            {preview}
          </Text>
        )
      )}
    </Flex>
  );
  return gone ? (
    <Card size="1" className="phone-loot-card phone-handout-card phone-whisper-card-gone">
      {body}
    </Card>
  ) : (
    <Card asChild size="1" className="phone-loot-card phone-handout-card">
      <button
        type="button"
        className="phone-card-button"
        aria-label={`Open the handout: ${card.title}`}
        onClick={() => openHandout(card.handoutId)}
      >
        {body}
      </button>
    </Card>
  );
}
