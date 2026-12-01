import { Bot, Bug, Crown, Flame, Landmark, Martini, Mountain, Skull, User } from 'lucide-react';

import { useAudioEngine } from '../hooks/useAudioEngine.js';
import { useVoiceEffect } from '../hooks/useVoiceEffect.js';
import { VOICES } from '../lib/commands.js';
import { ToolButton } from './ToolButton.js';

export const VOICE_ICON: Record<(typeof VOICES)[number], typeof User> = {
  normal: User,
  giant: Mountain,
  imp: Bug,
  robot: Bot,
  demon: Skull,
  dragon: Flame,
  god: Crown,
  drunk: Martini,
  authoritative: Landmark,
};

export const VOICE_TIP: Record<(typeof VOICES)[number], string> = {
  normal: 'Your own voice',
  giant: 'Giant: slow and deep',
  imp: 'Imp: small and shrill',
  robot: 'Robot: metallic',
  demon: 'Demon: low and growling',
  dragon: 'Dragon: vast, rumbling, echoing',
  god: 'Voice of God: booming and layered, in a great hall',
  drunk: 'Drunk: swaying and slurred',
  authoritative: 'Authoritative: firm, lower, with a touch of room',
};

/** The DM's character voices, as icons. Anything but your own voice turns echo cancellation off. */
export function VoiceStrip() {
  const { current, error, choose } = useVoiceEffect();
  const engine = useAudioEngine();
  return (
    <div className="vtt-deck-chips">
      {VOICES.map((v) => {
        const Icon = VOICE_ICON[v];
        return (
          <ToolButton
            key={v}
            label={VOICE_TIP[v]}
            pressed={v === current}
            onClick={() => void choose(v)}
          >
            <Icon size={15} />
          </ToolButton>
        );
      })}
      {current !== 'normal' && engine?.active !== 'mixer' && (
        <span className="vtt-muted">Echo cancellation is off while a character voice is on.</span>
      )}
      {error && (
        <span className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {error}
        </span>
      )}
    </div>
  );
}
