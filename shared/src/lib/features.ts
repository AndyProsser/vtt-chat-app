import type { ServerFeatures } from '../types/features.js';

/** What an app assumes about a server that does not say (a 0.8 server): everything on, as before. */
export const ALL_FEATURES: ServerFeatures = {
  ai: true,
  recording: true,
  bridge: true,
  playerMap: true,
};

/** Reads the `features` field of `/api/version`, tolerating a missing, malformed or partial one. */
export function featuresOrAll(raw: unknown): ServerFeatures {
  if (raw === null || typeof raw !== 'object') return { ...ALL_FEATURES };
  const given = raw as Record<string, unknown>;
  const pick = (key: keyof ServerFeatures): boolean =>
    typeof given[key] === 'boolean' ? given[key] : ALL_FEATURES[key];
  return {
    ai: pick('ai'),
    recording: pick('recording'),
    bridge: pick('bridge'),
    playerMap: pick('playerMap'),
  };
}
