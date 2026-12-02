import { VolumeX } from 'lucide-react';

/** Shown while the DM is not connected to the room: the effects buttons are off, everything else still works. */
export function EffectsOffNotice({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`vtt-effects-off${compact ? ' vtt-effects-off-compact' : ''}`} role="status">
      <VolumeX size={14} aria-hidden />
      <span>
        {compact
          ? 'Effects are off: connect to the voice channel to play them.'
          : 'Effects are off because you are not connected to the voice channel. Connect with the microphone button to play sounds. You can still add and edit scenes, favourites and your own sounds.'}
      </span>
    </div>
  );
}
