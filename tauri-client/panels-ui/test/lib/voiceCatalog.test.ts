import { describe, expect, it } from 'vitest';

import { toneHint, toneLabel, type VoiceCatalog } from '../../src/lib/voiceCatalog.js';

const catalog: VoiceCatalog = {
  characters: [{ name: 'normal', label: 'Normal', icon: 'user', tip: 'Your own voice' }],
  tones: [
    { name: 'off', label: 'Off', hint: 'As it is.' },
    { name: 'warm', label: 'Warm', hint: 'More body.' },
  ],
  defaultTone: 'warm',
};

describe('voice catalogue helpers', () => {
  it('finds a tone label and hint by name', () => {
    expect(toneLabel(catalog, 'warm')).toBe('Warm');
    expect(toneHint(catalog, 'warm')).toBe('More body.');
  });
  it('falls back quietly before the catalogue has loaded or for an unknown name', () => {
    expect(toneLabel(null, 'warm')).toBe('warm');
    expect(toneHint(null, 'warm')).toBe('');
    expect(toneHint(catalog, 'loud')).toBe('');
  });
});
