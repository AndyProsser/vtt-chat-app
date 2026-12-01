import { TextField } from '@radix-ui/themes';
import { Search, Volume2 } from 'lucide-react';
import { useMemo, useState } from 'react';

import { useHoldPlays } from '../../hooks/useHoldPlays.js';
import { soundIcon } from '../../lib/soundIcons.js';
import { searchSounds, type FlatSound } from '../../lib/stingers.js';
import { ToolButton } from '../ToolButton.js';
import { MixSlider } from './MixSlider.js';

const RECENT_SHOWN = 8;

/**
 * The FX at a glance: a search box and the FX volume, then your Favourites and your Recent as icon buttons
 * (the name is the tip). A click plays; a press held past a moment loops until let go; right-click
 * favourites or unfavourites. Typing in the search swaps the buttons for what matches.
 */
export function DeckFx({
  sounds,
  favourites,
  recent,
  volume,
  onVolume,
  onPlay,
  onHoldStart,
  onHoldEnd,
  onToggleFavourite,
  disabled = false,
}: {
  sounds: FlatSound[];
  favourites: string[];
  recent: string[];
  volume: number;
  onVolume: (v: number) => void;
  onPlay: (s: FlatSound) => void;
  onHoldStart: (s: FlatSound, playId: string) => void;
  onHoldEnd: (playId: string) => void;
  onToggleFavourite: (soundId: string) => void;
  /** Effects are off (not in the voice channel): playing does nothing, favouriting still works. */
  disabled?: boolean;
}) {
  const [query, setQuery] = useState('');
  const holdFor = useHoldPlays(onHoldStart, onHoldEnd);
  const byId = useMemo(() => new Map(sounds.map((s) => [s.soundId, s])), [sounds]);
  const known = (ids: string[]) =>
    ids.map((id) => byId.get(id)).filter((s): s is FlatSound => s !== undefined);
  const favs = known(favourites);
  const recents = known(recent.filter((id) => !favourites.includes(id))).slice(0, RECENT_SHOWN);
  const hits = query.trim() ? searchSounds(sounds, query).slice(0, 16) : [];

  const chip = (s: FlatSound) => {
    const Icon = soundIcon(s.label, s.board);
    const fav = favourites.includes(s.soundId);
    return (
      <ToolButton
        key={s.soundId}
        label={`${s.label} (${s.board}); hold to keep it playing, right-click to ${fav ? 'unfavourite' : 'favourite'}`}
        pressed={fav}
        aria-disabled={disabled}
        {...(disabled ? { className: 'vtt-tool-dim' } : {})}
        onPointerDown={(e) => e.button === 0 && !disabled && holdFor(s).down()}
        onPointerCancel={() => holdFor(s).up()}
        onClick={() => {
          if (disabled) return;
          if (!holdFor(s).takeClickSuppression()) onPlay(s);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          onToggleFavourite(s.soundId);
        }}
      >
        <Icon size={15} />
      </ToolButton>
    );
  };
  return (
    <div className="vtt-dfx">
      <div className="vtt-dfx-bar">
        <TextField.Root
          size="1"
          aria-label="Search sounds"
          placeholder="Search sounds"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ flex: 1 }}
        >
          <TextField.Slot>
            <Search size={13} aria-hidden />
          </TextField.Slot>
        </TextField.Root>
        <MixSlider label="FX volume" icon={Volume2} value={volume} onChange={onVolume} />
      </div>
      {query.trim() ? (
        <div className="vtt-deck-chips">
          {hits.length === 0 ? <span className="vtt-muted">No sounds match.</span> : hits.map(chip)}
        </div>
      ) : (
        <div className="vtt-dfx-cards">
          <section className="vtt-dfx-card" aria-label="Favourites">
            <span className="vtt-dfx-label">Favourites</span>
            <div className="vtt-dfx-chips">
              {favs.length === 0 && (
                <span className="vtt-muted">Right-click a sound to add one.</span>
              )}
              {favs.map(chip)}
            </div>
          </section>
          <section className="vtt-dfx-card" aria-label="Recent">
            <span className="vtt-dfx-label">Recent</span>
            <div className="vtt-dfx-chips">
              {recents.length === 0 && <span className="vtt-muted">Nothing played yet.</span>}
              {recents.map(chip)}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
