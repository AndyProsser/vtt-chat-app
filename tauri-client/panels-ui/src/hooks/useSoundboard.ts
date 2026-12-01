import { useMemo, useState } from 'react';

import { sceneIcon } from '../lib/sceneIcons.js';
import { defaultPins, flattenSounds, type FlatSound } from '../lib/stingers.js';
import { accountErrorMessage, syncCommand, voiceEffectSet } from '../lib/tauriBridge.js';
import type { SoundLibrary } from '../types/index.js';
import { VOICES } from '../lib/commands.js';
import { VOICE_ICON, VOICE_TIP } from '../components/voiceInfo.js';
import type { PickerChoice } from '../components/soundboard/HoverPicker.js';
import { useAccount } from './useAccount.js';
import { useActiveScene } from './useActiveScene.js';
import { useConnected } from './useConnected.js';
import { useCampaignQuery } from './useCampaignQuery.js';
import { usePins } from './usePins.js';
import { useRecentSounds } from './useRecentSounds.js';
import { useSoundLevels } from './useSoundLevels.js';
import { useVoiceEffect } from './useVoiceEffect.js';

const voiceName = (v: string) => (v === 'normal' ? 'Your voice' : v[0]!.toUpperCase() + v.slice(1));

/**
 * Everything the DM's sound controls share, so the drawer above the chat and the soundboard window act the
 * same: the library, the voice and scene now playing, favourites, recent, the two volumes, and the commands.
 */
export function useSoundboard() {
  const { status } = useAccount();
  const connected = useConnected();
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
  const release = (playId: string) => void send('sound.stop', { playId });
  const reset = () => {
    void send('sound.stop', {});
    void voiceEffectSet('normal').catch((e: unknown) => setActionError(accountErrorMessage(e)));
  };

  const voiceChoices: PickerChoice[] = VOICES.filter((v) => v !== 'normal').map((v) => ({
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
  return {
    /** In the voice channel: effects are heard through it, so they are off when this is false. */
    connected,
    data,
    reload,
    problem: error ?? actionError,
    sounds,
    scenes,
    favourites: pins,
    toggleFavourite,
    recent,
    levels,
    setLevels,
    activeScene,
    voice,
    chooseVoice,
    voiceChoices,
    sceneChoices,
    play,
    hold,
    release,
    reset,
    startScene: (id: string) => void send('scene.start', { sceneId: id }),
    stopScene: () => void send('scene.stop', {}),
  };
}
