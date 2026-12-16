import { describe, expect, it } from 'vitest';

describe('parseRecordCues', () => {
  it('defaults to scene changes only, and takes lists, all and none', async () => {
    const { parseRecordCues } = await import('../../src/lib/config.js');
    expect([...parseRecordCues(undefined)]).toEqual(['scene']);
    expect([...parseRecordCues('')]).toEqual(['scene']);
    expect([...parseRecordCues('scene, groups')].sort()).toEqual(['groups', 'scene']);
    expect([...parseRecordCues('ALL')].sort()).toEqual(['groups', 'scene', 'sounds', 'voice']);
    expect([...parseRecordCues('none')]).toEqual([]);
    expect([...parseRecordCues('bogus')]).toEqual([]);
  });
});

describe('loadConfig mail settings', () => {
  it('needs PUBLIC_URL when SMTP_URL is set', async () => {
    const { loadConfig } = await import('../../src/lib/config.js');
    expect(() => loadConfig({ SMTP_URL: 'smtp://relay:25' })).toThrow(/PUBLIC_URL/);
    const both = loadConfig({ SMTP_URL: 'smtp://relay:25', PUBLIC_URL: 'https://x.test' });
    expect(both.smtp?.url).toBe('smtp://relay:25');
    expect(loadConfig({}).smtp).toBeUndefined();
  });
});

describe('loadConfig starter sounds', () => {
  it('are on unless STARTER_SOUNDS=0', async () => {
    const { loadConfig } = await import('../../src/lib/config.js');
    expect(loadConfig({}).starterSounds).toBe(true);
    expect(loadConfig({ STARTER_SOUNDS: '1' }).starterSounds).toBe(true);
    expect(loadConfig({ STARTER_SOUNDS: '0' }).starterSounds).toBe(false);
  });
});

describe('loadConfig features', () => {
  it('keeps an existing install as AI and recording, with the rest off', async () => {
    const { loadConfig } = await import('../../src/lib/config.js');
    expect(loadConfig({ RECORDINGS_DIR: '/out' }).features).toEqual({
      ai: true,
      recording: true,
      bridge: false,
      playerMap: false,
    });
  });

  it('is plain with no recordings directory and no switches', async () => {
    const { loadConfig } = await import('../../src/lib/config.js');
    expect(loadConfig({}).features).toEqual({
      ai: false,
      recording: false,
      bridge: false,
      playerMap: false,
    });
  });

  it('takes the AI off and recording with it (recording without AI is not offered)', async () => {
    const { loadConfig } = await import('../../src/lib/config.js');
    const f = loadConfig({ RECORDINGS_DIR: '/out', FEATURE_AI: 'false' }).features;
    expect(f.ai).toBe(false);
    expect(f.recording).toBe(false);
  });

  it('can turn recording off with the AI still on', async () => {
    const { loadConfig } = await import('../../src/lib/config.js');
    const f = loadConfig({ RECORDINGS_DIR: '/out', FEATURE_RECORDING: 'false' }).features;
    expect(f.ai).toBe(true);
    expect(f.recording).toBe(false);
  });

  it('can switch the AI on for a server with no recordings directory, and recording stays off', async () => {
    const { loadConfig } = await import('../../src/lib/config.js');
    const f = loadConfig({ FEATURE_AI: 'true' }).features;
    expect(f.ai).toBe(true);
    expect(f.recording).toBe(false);
  });
});
