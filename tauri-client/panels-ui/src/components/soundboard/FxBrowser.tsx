import { Slider, Tabs, TextField } from '@radix-ui/themes';
import { Search, Star, Volume2 } from 'lucide-react';
import { useMemo, useState } from 'react';

import { useHoldPlays } from '../../hooks/useHoldPlays.js';
import {
  FX_CATEGORIES,
  FX_CATEGORY_LABELS,
  inCategory,
  type FxCategory,
} from '../../lib/fxCategories.js';
import { soundIcon } from '../../lib/soundIcons.js';
import { deckFull, MAX_PINS, type FlatSound } from '../../lib/stingers.js';
import { ToolButton } from '../ToolButton.js';

type Filter = 'all' | 'recent' | 'favourites' | FxCategory;

/**
 * The FX: every one-shot sound, found by search and by filter (All, Recent, Favourites, then the six
 * categories). A click plays; a press held past a moment loops until let go; the star favourites it onto
 * the deck. The FX volume sits beside the search.
 */
export function FxBrowser({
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
  onPlay: (sound: FlatSound) => void;
  onHoldStart: (sound: FlatSound, playId: string) => void;
  onHoldEnd: (playId: string) => void;
  onToggleFavourite: (soundId: string) => void;
  /** Effects are off (not in the voice channel): the play buttons are disabled; favourites still work. */
  disabled?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const holdFor = useHoldPlays(onHoldStart, onHoldEnd);
  const byId = useMemo(() => new Map(sounds.map((s) => [s.soundId, s])), [sounds]);
  const shown = useMemo(() => {
    const pool =
      filter === 'recent'
        ? recent.map((id) => byId.get(id)).filter((s): s is FlatSound => s !== undefined)
        : filter === 'favourites'
          ? favourites.map((id) => byId.get(id)).filter((s): s is FlatSound => s !== undefined)
          : inCategory(sounds, filter === 'all' ? undefined : filter);
    const q = query.trim().toLowerCase();
    return q ? pool.filter((s) => `${s.label} ${s.board}`.toLowerCase().includes(q)) : pool;
  }, [filter, query, sounds, byId, recent, favourites]);
  const full = deckFull(favourites);
  const empty =
    filter === 'recent'
      ? 'Nothing played yet.'
      : filter === 'favourites'
        ? 'Nothing favourited yet. The star on a sound adds it to your deck.'
        : 'No sounds match.';
  return (
    <div className="vtt-fx">
      <div className="vtt-fx-bar">
        <TextField.Root
          size="1"
          aria-label="Search sounds"
          placeholder="Search sounds"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ flex: 1 }}
        >
          <TextField.Slot>
            <Search size={14} aria-hidden />
          </TextField.Slot>
        </TextField.Root>
        <label className="vtt-deck-mix" title={`FX volume: ${Math.round(volume * 100)}%`}>
          <Volume2 size={13} aria-hidden />
          <Slider
            aria-label="FX volume"
            size="1"
            min={0}
            max={100}
            value={[Math.round(volume * 100)]}
            onValueChange={([v]) => onVolume((v ?? 0) / 100)}
          />
        </label>
      </div>
      <Tabs.Root value={filter} onValueChange={(v) => setFilter(v as Filter)}>
        <Tabs.List size="1">
          <Tabs.Trigger value="all">All</Tabs.Trigger>
          <Tabs.Trigger value="recent">Recent</Tabs.Trigger>
          <Tabs.Trigger value="favourites">Favourites</Tabs.Trigger>
          {FX_CATEGORIES.map((c) => (
            <Tabs.Trigger key={c} value={c}>
              {FX_CATEGORY_LABELS[c]}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
      </Tabs.Root>
      {shown.length === 0 && <span className="vtt-muted">{empty}</span>}
      <div className="vtt-fx-grid">
        {shown.map((s) => {
          const Icon = soundIcon(s.label, s.board);
          const fav = favourites.includes(s.soundId);
          return (
            <div key={s.soundId} className="vtt-fx-tile">
              <button
                type="button"
                className="vtt-fx-play"
                disabled={disabled}
                title={`${s.label} (${s.board}). Hold to keep it playing.`}
                onPointerDown={(e) => e.button === 0 && holdFor(s).down()}
                onPointerCancel={() => holdFor(s).up()}
                onClick={() => {
                  if (!holdFor(s).takeClickSuppression()) onPlay(s);
                }}
              >
                <Icon size={14} aria-hidden />
                <span className="vtt-fx-name">{s.label}</span>
              </button>
              <ToolButton
                label={
                  fav
                    ? `Remove ${s.label} from favourites`
                    : full
                      ? `The deck holds ${MAX_PINS}: remove one first`
                      : `Favourite ${s.label}`
                }
                pressed={fav}
                disabled={!fav && full}
                onClick={() => onToggleFavourite(s.soundId)}
              >
                <Star size={13} />
              </ToolButton>
            </div>
          );
        })}
      </div>
    </div>
  );
}
