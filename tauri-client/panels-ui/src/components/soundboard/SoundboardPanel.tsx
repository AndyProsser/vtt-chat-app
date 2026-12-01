import { Tabs } from '@radix-ui/themes';

import { useSoundboard } from '../../hooks/useSoundboard.js';
import { MySounds } from '../deck/MySounds.js';
import { EffectsOffNotice } from './EffectsOffNotice.js';
import { FxBrowser } from './FxBrowser.js';
import { ScenesManager } from './ScenesManager.js';

/**
 * The soundboard's own window (the sliders button on the sound drawer opens it): where sounds are found and
 * managed. FX to search and filter, Scenes to see, duplicate and edit, and My sounds for your own uploads.
 * Playing and the Voice and Scene pickers stay on the drawer above the chat.
 */
export function SoundboardPanel() {
  const sb = useSoundboard();
  return (
    <div className="vtt-sb">
      {sb.problem && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {sb.problem}
        </div>
      )}
      {!sb.connected && <EffectsOffNotice />}
      <Tabs.Root defaultValue="fx">
        <Tabs.List size="1">
          <Tabs.Trigger value="fx">FX</Tabs.Trigger>
          <Tabs.Trigger value="scenes">Scenes</Tabs.Trigger>
          <Tabs.Trigger value="mine">My sounds</Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="fx">
          <FxBrowser
            sounds={sb.sounds}
            favourites={sb.favourites}
            recent={sb.recent}
            volume={sb.levels.stingers}
            onVolume={(v) => sb.setLevels({ stingers: v })}
            onPlay={sb.play}
            onHoldStart={sb.hold}
            onHoldEnd={sb.release}
            onToggleFavourite={sb.toggleFavourite}
            disabled={!sb.connected}
          />
        </Tabs.Content>
        <Tabs.Content value="scenes">
          <ScenesManager
            allSounds={sb.data?.sounds ?? []}
            scenes={sb.scenes}
            activeScene={sb.activeScene}
            canPlay={sb.connected}
            onStart={sb.startScene}
            onStop={sb.stopScene}
            onChanged={sb.reload}
          />
        </Tabs.Content>
        <Tabs.Content value="mine">
          <MySounds
            sounds={sb.data?.sounds ?? []}
            boards={sb.data?.boards ?? []}
            onChanged={sb.reload}
          />
        </Tabs.Content>
      </Tabs.Root>
    </div>
  );
}
