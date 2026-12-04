import { Clapperboard, RotateCcw, SlidersHorizontal, Volume2 } from 'lucide-react';

import { useAsideOn } from '../../hooks/useAsideOn.js';
import { useAudioEngine } from '../../hooks/useAudioEngine.js';
import { useSoundboard } from '../../hooks/useSoundboard.js';
import { PanelPopover } from '../PanelPopover.js';
import { SoundboardPanel } from '../soundboard/SoundboardPanel.js';
import { voiceIcon } from '../voiceInfo.js';
import { ToolButton } from '../ToolButton.js';
import { EffectsOffNotice } from '../soundboard/EffectsOffNotice.js';
import { HoverPicker } from '../soundboard/HoverPicker.js';
import { DeckFx } from './DeckFx.js';
import { MixSlider } from './MixSlider.js';

/**
 * The DM's sound drawer above the chat, always in one piece: the Voice and Scene pickers (hover for the
 * choices, click the lit one to stop it) with the scene volume on the left, and the FX on the right.
 * Reset stops every sound and goes back to your own voice; the sliders button opens the Soundboard window,
 * where sounds are found and managed.
 */
export function SoundDrawer() {
  const sb = useSoundboard();
  const engine = useAudioEngine();
  // A private talk turns effects off: only the running scene carries on, and it can be stopped, not changed.
  const aside = useAsideOn();
  return (
    <div className="vtt-deck">
      <div className="vtt-deck-head">
        <span className="vtt-deck-title">Sound Effects</span>
        {!sb.connected && <EffectsOffNotice compact />}
        {aside && (
          <span className="vtt-muted" role="status">
            Effects are off during a private talk. Stop scene still works.
          </span>
        )}
        <PanelPopover
          panel="soundboard"
          title="Soundboard"
          width={520}
          below=".vtt-deck-head"
          trigger={
            <ToolButton
              className="vtt-deck-pop"
              label="Soundboard: find and play sounds, and manage scenes and your own sounds"
            >
              <SlidersHorizontal size={15} />
            </ToolButton>
          }
        >
          <SoundboardPanel />
        </PanelPopover>
      </div>
      {sb.problem && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {sb.problem}
        </div>
      )}
      <div className="vtt-deck-body">
        <div className="vtt-deck-side">
          <HoverPicker
            compact
            disabled={!sb.connected || aside}
            side="bottom"
            title="Voice"
            idle="Your voice"
            idleIcon={voiceIcon('user')}
            choices={sb.voiceChoices}
            activeId={sb.voice === 'normal' ? undefined : sb.voice}
            onChoose={(id) => void sb.chooseVoice(id)}
            onStop={() => void sb.chooseVoice('normal')}
          />
          <HoverPicker
            compact
            disabled={!sb.connected || aside}
            side="bottom"
            title="Scene"
            idle="No scene"
            idleIcon={Clapperboard}
            choices={sb.sceneChoices}
            activeId={sb.activeScene}
            onChoose={sb.startScene}
            onStop={sb.stopScene}
          />
          <MixSlider
            label="Scene volume"
            icon={Volume2}
            value={sb.levels.scenes}
            onChange={(v) => sb.setLevels({ scenes: v })}
            disabled={aside}
          />
          <ToolButton
            label="Stop every sound and go back to your own voice"
            className="vtt-deck-stop"
            danger
            text="Stop Effects"
            onClick={sb.reset}
          >
            <RotateCcw size={15} />
          </ToolButton>
        </div>
        <DeckFx
          sounds={sb.sounds}
          favourites={sb.favourites}
          recent={sb.recent}
          volume={sb.levels.stingers}
          onVolume={(v) => sb.setLevels({ stingers: v })}
          onPlay={sb.play}
          onHoldStart={sb.hold}
          onHoldEnd={sb.release}
          onToggleFavourite={sb.toggleFavourite}
          disabled={!sb.connected || aside}
        />
      </div>
      {sb.voice !== 'normal' && engine?.active !== 'mixer' && (
        <span className="vtt-muted">Echo cancellation is off while a character voice is on.</span>
      )}
    </div>
  );
}
