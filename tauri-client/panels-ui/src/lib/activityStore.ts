import {
  ACTIVITY_LEVELS,
  DEFAULT_ACTIVITY_LEVEL,
  bumpActivity,
  type ActivityKind,
  type ActivityLevel,
  type TableActivity,
} from '@vtt-chat-app/shared';
import { create } from 'zustand';

import { STORAGE_KEYS } from '../consts/storage.js';
import type { CampaignSummary } from '../types/index.js';

export function readActivityLevel(): ActivityLevel {
  try {
    const v = localStorage.getItem(STORAGE_KEYS.activityLevel);
    return ACTIVITY_LEVELS.find((l) => l === v) ?? DEFAULT_ACTIVITY_LEVEL;
  } catch {
    return DEFAULT_ACTIVITY_LEVEL;
  }
}

function writeActivityLevel(level: ActivityLevel): void {
  try {
    localStorage.setItem(STORAGE_KEYS.activityLevel, level);
  } catch {
    /* kept for this session only */
  }
}

interface ActivityStore {
  /** Per table id: what has happened there since it was last read. */
  activity: Record<string, TableActivity>;
  level: ActivityLevel;
  /** The table list from the server: its counts are the truth, a live recording dot is kept. */
  seed: (tables: readonly CampaignSummary[]) => void;
  bump: (campaignId: string, kind: ActivityKind) => void;
  /** The table is being read: everything on it is seen. */
  clear: (campaignId: string) => void;
  setLevel: (level: ActivityLevel) => void;
}

/**
 * A cache of what the server says about the tables you are not in (STATE-AND-RESILIENCE.md): counts come with the table
 * list and move with `table.activity`; the level only decides what is *shown*, so changing it needs no refetch.
 */
export const useActivityStore = create<ActivityStore>((set) => ({
  activity: {},
  level: readActivityLevel(),
  seed: (tables) =>
    set((s) => {
      const next: Record<string, TableActivity> = {};
      for (const t of tables) {
        next[t.id] = {
          chat: t.unreadChat ?? 0,
          whispers: t.unreadWhispers ?? 0,
          recording: s.activity[t.id]?.recording ?? false,
        };
      }
      return { activity: next };
    }),
  bump: (campaignId, kind) =>
    set((s) => ({
      activity: { ...s.activity, [campaignId]: bumpActivity(s.activity[campaignId], kind) },
    })),
  clear: (campaignId) =>
    set((s) => {
      const cur = s.activity[campaignId];
      if (!cur || (cur.chat === 0 && cur.whispers === 0 && !cur.recording)) return s;
      return {
        activity: { ...s.activity, [campaignId]: { chat: 0, whispers: 0, recording: false } },
      };
    }),
  setLevel: (level) => {
    writeActivityLevel(level);
    set({ level });
  },
}));
