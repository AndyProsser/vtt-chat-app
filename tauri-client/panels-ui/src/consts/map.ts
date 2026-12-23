import type { GlossaryKind } from '@vtt-chat-app/shared';

/** Mid tones, readable on both a light and a dark background. */
export const KIND_COLOURS: Record<GlossaryKind, string> = {
  person: '#7f77dd',
  creature: '#d4537e',
  place: '#1d9e75',
  group: '#d85a30',
  item: '#ba7517',
  quest: '#378add',
  thread: '#639922',
  spell: '#a05cc4',
  other: '#878787',
};

export const MIN_RADIUS = 6;
export const MAX_RADIUS = 18;
export const PLAY_STEP_MS = 900;
export const MIN_SCALE = 0.2;
export const MAX_SCALE = 4;
/** Zoomed out further than this, only the focused or found names are written. */
export const LABEL_SCALE = 0.6;
