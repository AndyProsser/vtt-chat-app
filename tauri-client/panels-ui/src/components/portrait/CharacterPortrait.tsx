import { usePortraitCharacter } from '../../hooks/usePortrait.js';
import { PortraitSection } from './PortraitSection.js';

/** The portrait of someone's character in the popup, when the reader may open it. Mounted only while it is open. */
export function CharacterPortrait({ userId, name }: { userId: string; name: string }) {
  const characterId = usePortraitCharacter(userId, name);
  return characterId ? <PortraitSection characterId={characterId} /> : null;
}
