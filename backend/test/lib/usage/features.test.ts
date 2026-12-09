import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  FEATURE_ENTRIES,
  featureOf,
  foundNothing,
  frameFeature,
} from '../../../src/lib/usage/features.js';

const C = '11111111-1111-4111-8111-111111111111';
const R = '22222222-2222-4222-8222-222222222222';

describe('featureOf', () => {
  it('names a listed request, with its campaign, whatever the ids and query', () => {
    expect(featureOf('GET', `/api/campaigns/${C}/recall?q=osric`, undefined)).toEqual({
      feature: 'recall.search',
      campaignId: C,
    });
    expect(featureOf('GET', `/api/campaigns/${C}/recordings/${R}/transcript`, undefined)).toEqual({
      feature: 'history.transcript',
      campaignId: C,
    });
    expect(featureOf('GET', `/api/campaigns/${C}/recordings/search?q=x`, undefined)?.feature).toBe(
      'history.search',
    );
    expect(featureOf('POST', '/api/campaigns', {})).toEqual({
      feature: 'campaign.create',
      campaignId: null,
    });
  });

  it('counts a recording action by its name, and nothing else the route is sent', () => {
    expect(featureOf('POST', `/api/campaigns/${C}/recording`, { action: 'pause' })?.feature).toBe(
      'recording.pause',
    );
    expect(featureOf('POST', `/api/campaigns/${C}/recording`, { action: 'explode' })).toBeNull();
    expect(featureOf('POST', `/api/campaigns/${C}/recording`, undefined)).toBeNull();
  });

  it('counts nothing that is not listed, and nothing by the wrong method', () => {
    expect(featureOf('GET', '/api/health', undefined)).toBeNull();
    expect(featureOf('GET', `/api/campaigns/${C}/members`, undefined)).toBeNull();
    expect(featureOf('DELETE', `/api/campaigns/${C}/recall`, undefined)).toBeNull();
  });
});

describe('frameFeature', () => {
  it('names a chat line or a whisper, a soundboard play and an end of session, and ignores the chatter', () => {
    expect(frameFeature('chat.message', { text: 'hi' })).toBe('chat.send');
    expect(frameFeature('chat.message', { text: 'psst', to: 'u2' })).toBe('chat.whisper');
    expect(frameFeature('sound.play', {})).toBe('soundboard.play');
    expect(frameFeature('table.hangup', {})).toBe('session.end');
    for (const noise of ['stats.report', 'audio.state', 'speaking.set', 'resume', 'sound.volume'])
      expect(frameFeature(noise, {})).toBeNull();
  });
});

describe('foundNothing', () => {
  it('is true only for an empty search', () => {
    expect(foundNothing('history.search', { hits: [] })).toBe(true);
    expect(foundNothing('history.search', { hits: [{}] })).toBe(false);
    expect(foundNothing('recall.search', { passages: [], entries: [] })).toBe(true);
    expect(foundNothing('recall.search', { passages: [], entries: [{}] })).toBe(false);
    expect(foundNothing('recall.search', null)).toBe(false);
    expect(foundNothing('loot.drop', { hits: [] })).toBe(false);
  });
});

describe('the feature table against the wire inventory', () => {
  const contract = JSON.parse(
    readFileSync(
      fileURLToPath(new URL('../../../../shared/protocol.contract.json', import.meta.url)),
      'utf8',
    ),
  ) as { summary: unknown; routes?: string[]; restRoutes?: string[] };
  const text = JSON.stringify(contract);

  it('lists only routes that still exist', () => {
    for (const e of FEATURE_ENTRIES)
      expect(text, `${e.file} ${e.method} ${e.path}`).toContain(
        `http/${e.file} ${e.method} ${e.path}"`,
      );
  });
});
