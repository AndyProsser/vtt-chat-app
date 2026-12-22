import { describe, expect, it } from 'vitest';

import {
  normalizeSettingsTab,
  SETTINGS_TABS,
  settingsTabsFor,
} from '../../src/lib/settingsTabs.js';

describe('settings tabs', () => {
  it('lists Profile, Appearance, Audio, Hotkeys, Notifications, Players in order', () => {
    expect(SETTINGS_TABS.map((t) => t.id)).toEqual([
      'profile',
      'appearance',
      'audio',
      'hotkeys',
      'notifications',
      'players',
    ]);
  });
  it('shows Players to everyone', () => {
    expect(settingsTabsFor(true).map((t) => t.id)).toContain('players');
    expect(settingsTabsFor(false).map((t) => t.id)).toContain('players');
  });
  it('maps the old quality tab to players', () => {
    expect(normalizeSettingsTab('quality')).toBe('players');
  });
  it('keeps current ids', () => {
    for (const t of SETTINGS_TABS) expect(normalizeSettingsTab(t.id)).toBe(t.id);
  });
  it('maps the old general tab to audio', () => {
    expect(normalizeSettingsTab('general')).toBe('audio');
  });
  it('sends the old campaign and sessions tabs (now in the Campaign panel) to profile', () => {
    expect(normalizeSettingsTab('campaign')).toBe('profile');
    expect(normalizeSettingsTab('sessions')).toBe('profile');
  });
  it('falls back to profile for unknown or missing ids', () => {
    expect(normalizeSettingsTab('nope')).toBe('profile');
    expect(normalizeSettingsTab(undefined)).toBe('profile');
    expect(normalizeSettingsTab(null)).toBe('profile');
    expect(normalizeSettingsTab('')).toBe('profile');
  });
});
