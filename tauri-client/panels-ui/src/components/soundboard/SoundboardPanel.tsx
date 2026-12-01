import { Tabs } from '@radix-ui/themes';
import { Clapperboard, RotateCcw, User, Volume2 } from 'lucide-react';
import { useMemo, useState } from 'react';

import { useAccount } from '../../hooks/useAccount.js';
import { useActiveScene } from '../../hooks/useActiveScene.js';
import { useCampaignQuery } from '../../hooks/useCampaignQuery.js';
import { usePins } from '../../hooks/usePins.js';
import { useRecentSounds } from '../../hooks/useRecentSounds.js';
import { useSoundLevels } from '../../hooks/useSoundLevels.js';
import { useVoiceEffect } from '../../hooks/useVoiceEffect.js';
import { VOICES } from '../../lib/commands.js';
import { sceneIcon } from '../../lib/sceneIcons.js';
import { defaultPins, flattenSounds, type FlatSound } from '../../lib/stingers.js';
import { accountErrorMessage, syncCommand, voiceEffectSet } from '../../lib/tauriBridge.js';
import type { SoundLibrary } from '../../types/index.js';
import { MixSlider } from '../deck/MixSlider.js';
import { MySounds } from '../deck/MySounds.js';
import { ToolButton } from '../ToolButton.js';
import { VOICE_ICON, VOICE_TIP } from '../VoiceStrip.js';
import { FxBrowser } from './FxBrowser.js';
import { HoverPicker, type PickerChoice } from './HoverPicker.js';
import { ScenesManager } from './ScenesManager.js';

const voiceName = (v: string) => (v === 'normal' ? 'Your voice' : v[0]!.toUpperCase() + v.slice(1));

/**
 * The soundboard's own window (the cog on the sound drawer opens it). The left quarter holds the Voice
 * and Scene pickers and the scene volume; the right three quarters hold the FX, your scenes and your own
 * sounds. The drawer above the chat stays the quick way to play; this is where sounds are found and managed.
 */
export function SoundboardPanel() {
  const { status } = useAccount();
  const campaignId = status?.campaignId ?? null;
  const { data, error, reload } = useCampaignQuery<SoundLibrary>('soundboard/library', []);
  const activeScene = useActiveScene();
  const { current: voice, choose: chooseVoice } = useVoiceEffect();
  const { levels, set: setLevels } = useSoundLevels();
  const { recent, add: addRecent } = useRecentSounds(campaignId);
  const [actionError, setActionError] = useState<string>();
  const sounds = useMemo(() => flattenSounds(data?.boards ?? []), [data]);
  const fallback = useMemo(() => defaultPins(sounds), [sounds]);
  const { pins, toggle: toggleFavourite } = usePins(campaignId, fallback);
  const scenes = useMemo(() => data?.scenes ?? [], [data]);

  async function send(t: string, d: Record<string, unknown>) {
    try {
      setActionError(undefined);
      await syncCommand(t, d);
    } catch (e) {
      setActionError(accountErrorMessage(e));
    }
  }
  const play = (s: FlatSound) => {
    addRecent(s.soundId);
    void send('sound.play', { soundId: s.soundId, mode: 'oneshot', volume: s.volume });
  };
  const hold = (s: FlatSound, playId: string) => {
    addRecent(s.soundId);
    void send('sound.play', { soundId: s.soundId, mode: 'loop', playId, volume: s.volume });
  };
  const reset = () => {
    void send('sound.stop', {});
    void voiceEffectSet('normal').catch((e: unknown) => setActionError(accountErrorMessage(e)));
  };

  const voices: PickerChoice[] = VOICES.map((v) => ({
    id: v,
    name: voiceName(v),
    note: VOICE_TIP[v],
    icon: VOICE_ICON[v],
  }));
  const sceneChoices: PickerChoice[] = scenes.map((s) => ({
    id: s.id,
    name: s.name,
    icon: sceneIcon(s.name),
  }));
  const problem = error ?? actionError;
  return (
    <div className="vtt-sb">
      <aside className="vtt-sb-side">
        <HoverPicker
          title="Voice"
          idle="Your voice"
          idleIcon={User}
          choices={voices.filter((v) => v.id !== 'normal')}
          activeId={voice === 'normal' ? undefined : voice}
          onChoose={(id) => void chooseVoice(id)}
          onStop={() => void chooseVoice('normal')}
        />
        <HoverPicker
          title="Scene"
          idle="No scene"
          idleIcon={Clapperboard}
          choices={sceneChoices}
          activeId={activeScene}
          onChoose={(id) => void send('scene.start', { sceneId: id })}
          onStop={() => void send('scene.stop', {})}
        />
        <MixSlider
          label="Scene volume"
          icon={Volume2}
          value={levels.scenes}
          onChange={(v) => setLevels({ scenes: v })}
        />
        <ToolButton
          label="Reset: stop every sound and go back to your own voice"
          danger
          text="Reset"
          onClick={reset}
        >
          <RotateCcw size={15} />
        </ToolButton>
      </aside>
      <section className="vtt-sb-main">
        {problem && (
          <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
            {problem}
          </div>
        )}
        <Tabs.Root defaultValue="fx">
          <Tabs.List size="1">
            <Tabs.Trigger value="fx">FX</Tabs.Trigger>
            <Tabs.Trigger value="scenes">Scenes</Tabs.Trigger>
            <Tabs.Trigger value="mine">My sounds</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="fx">
            <FxBrowser
              sounds={sounds}
              favourites={pins}
              recent={recent}
              volume={levels.stingers}
              onVolume={(v) => setLevels({ stingers: v })}
              onPlay={play}
              onHoldStart={hold}
              onHoldEnd={(playId) => void send('sound.stop', { playId })}
              onToggleFavourite={toggleFavourite}
            />
          </Tabs.Content>
          <Tabs.Content value="scenes">
            <ScenesManager allSounds={data?.sounds ?? []} scenes={scenes} onChanged={reload} />
          </Tabs.Content>
          <Tabs.Content value="mine">
            <MySounds sounds={data?.sounds ?? []} boards={data?.boards ?? []} onChanged={reload} />
          </Tabs.Content>
        </Tabs.Root>
      </section>
    </div>
  );
}
