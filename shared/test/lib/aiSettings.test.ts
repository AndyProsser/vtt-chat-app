import { describe, expect, it } from 'vitest';

import { effectiveBard, offeredBards } from '../../src/consts/bards.js';
import {
  AI_SETTING_KEYS,
  DEFAULT_AI_SETTINGS,
  isAiSettingKey,
  normaliseAiSettings,
  setAiSetting,
  SettingError,
  validateAiSettings,
  type AiSettingKey,
} from '../../src/lib/aiSettings.js';

describe('setAiSetting', () => {
  it('changes one key and leaves the input untouched', () => {
    const next = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.transcription.kind', 'remote');
    expect(next.transcription.kind).toBe('remote');
    expect(DEFAULT_AI_SETTINGS.transcription.kind).toBe('local');
  });

  it('keeps only the server root of a URL, without a trailing slash', () => {
    const next = setAiSetting(
      DEFAULT_AI_SETTINGS,
      'ai.transcription.url',
      'http://gaming-pc:8080/',
    );
    expect(next.transcription.url).toBe('http://gaming-pc:8080');
  });

  it('clears a URL or model with "none"', () => {
    const withUrl = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.llm.url', 'https://llm.example.com');
    expect(setAiSetting(withUrl, 'ai.llm.url', 'none').llm.url).toBeNull();
    const withModel = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.llm.model', 'llama3.1:8b');
    expect(withModel.llm.model).toBe('llama3.1:8b');
    expect(setAiSetting(withModel, 'ai.llm.model', 'none').llm.model).toBeNull();
  });

  it('accepts claude as the LLM kind only (not for transcription), and keeps it when read back', () => {
    const next = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.llm.kind', 'claude');
    expect(next.llm.kind).toBe('claude');
    expect(validateAiSettings(next)).toEqual([]);
    expect(normaliseAiSettings(JSON.parse(JSON.stringify(next))).llm.kind).toBe('claude');
    expect(() => setAiSetting(DEFAULT_AI_SETTINGS, 'ai.transcription.kind', 'claude')).toThrow(
      SettingError,
    );
  });

  it('accepts openai with a model, prices in dollars, and needs the model named', () => {
    let s = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.llm.kind', 'openai');
    expect(validateAiSettings(s).join()).toMatch(/no model is named/);
    s = setAiSetting(s, 'ai.llm.model', 'm');
    s = setAiSetting(s, 'ai.llm.price-in', '0.4');
    s = setAiSetting(s, 'ai.llm.price-out', '1.6');
    expect(validateAiSettings(s)).toEqual([]);
    const back = normaliseAiSettings(JSON.parse(JSON.stringify(s)));
    expect(back.llm).toMatchObject({ kind: 'openai', priceIn: 0.4, priceOut: 1.6 });
    expect(setAiSetting(s, 'ai.llm.price-in', 'none').llm.priceIn).toBeNull();
    expect(() => setAiSetting(s, 'ai.llm.price-in', '-1')).toThrow(SettingError);
    expect(() => setAiSetting(s, 'ai.llm.price-in', 'cheap')).toThrow(SettingError);
  });

  it('sets and clears ai.llm.context', () => {
    let s = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.llm.context', '40960');
    expect(s.llm.context).toBe(40960);
    s = setAiSetting(s, 'ai.llm.context', 'none');
    expect(s.llm.context).toBeNull();
  });

  it('sets the remote fallback models as a list, and clears them with none (0.8.3)', () => {
    let s = setAiSetting(
      DEFAULT_AI_SETTINGS,
      'ai.llm.fallback-models',
      ' qwen3.5:9b, llama3.1:8b ,',
    );
    expect(s.llm.fallbackModels).toEqual(['qwen3.5:9b', 'llama3.1:8b']);
    s = setAiSetting(s, 'ai.llm.fallback-models', 'none');
    expect(s.llm.fallbackModels).toEqual([]);
    expect(DEFAULT_AI_SETTINGS.llm.fallbackModels).toEqual([]);
  });

  it('reads settings stored before fallback models existed as having none', () => {
    const stored = JSON.parse(JSON.stringify(DEFAULT_AI_SETTINGS));
    delete stored.llm.fallbackModels;
    expect(normaliseAiSettings(stored).llm.fallbackModels).toEqual([]);
    expect(
      normaliseAiSettings({ ...stored, llm: { ...stored.llm, fallbackModels: ['a', 3, ''] } }).llm
        .fallbackModels,
    ).toEqual(['a']);
  });

  it('rejects a non-numeric or negative ai.llm.context', () => {
    expect(() => setAiSetting(DEFAULT_AI_SETTINGS, 'ai.llm.context', '-1')).toThrow(SettingError);
    expect(() => setAiSetting(DEFAULT_AI_SETTINGS, 'ai.llm.context', 'lots')).toThrow(SettingError);
  });

  it.each([
    ['ai.transcription.url', 'not a url'],
    ['ai.transcription.url', 'ftp://host/'],
    ['ai.llm.kind', 'cloud'],
    ['ai.fallback.enabled', 'maybe'],
    ['ai.fallback.after-seconds', '-5'],
    ['ai.fallback.after-seconds', '1.5'],
    ['ai.fallback.retry-seconds', '0'],
    ['ai.transcription.language', 'english please'],
  ] as [AiSettingKey, string][])('rejects %s = %s', (key, value) => {
    expect(() => setAiSetting(DEFAULT_AI_SETTINGS, key, value)).toThrow(SettingError);
  });

  it('accepts a zero fallback delay (switch immediately) and booleans in several spellings', () => {
    expect(
      setAiSetting(DEFAULT_AI_SETTINGS, 'ai.fallback.after-seconds', '0').fallback.afterSeconds,
    ).toBe(0);
    expect(setAiSetting(DEFAULT_AI_SETTINGS, 'ai.fallback.enabled', 'off').fallback.enabled).toBe(
      false,
    );
    expect(setAiSetting(DEFAULT_AI_SETTINGS, 'ai.fallback.enabled', 'YES').fallback.enabled).toBe(
      true,
    );
  });

  it('defaults ai.fallback.max-local-minutes to no limit (null): never lost, by default', () => {
    expect(DEFAULT_AI_SETTINGS.fallback.maxLocalMinutes).toBeNull();
  });

  it('sets ai.fallback.max-local-minutes, and clears it back to "none" (no limit)', () => {
    const capped = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.fallback.max-local-minutes', '45');
    expect(capped.fallback.maxLocalMinutes).toBe(45);
    expect(
      setAiSetting(capped, 'ai.fallback.max-local-minutes', 'none').fallback.maxLocalMinutes,
    ).toBeNull();
  });

  it('accepts 0 for ai.fallback.max-local-minutes, meaning "never fall back to local"', () => {
    const next = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.fallback.max-local-minutes', '0');
    expect(next.fallback.maxLocalMinutes).toBe(0);
  });

  it('rejects a negative or non-numeric ai.fallback.max-local-minutes', () => {
    expect(() => setAiSetting(DEFAULT_AI_SETTINGS, 'ai.fallback.max-local-minutes', '-1')).toThrow(
      SettingError,
    );
    expect(() =>
      setAiSetting(DEFAULT_AI_SETTINGS, 'ai.fallback.max-local-minutes', 'lots'),
    ).toThrow(SettingError);
  });

  it('knows every documented key', () => {
    for (const key of Object.keys(AI_SETTING_KEYS)) {
      expect(isAiSettingKey(key)).toBe(true);
    }
    expect(isAiSettingKey('ai.nonsense')).toBe(false);
  });
});

describe('validateAiSettings', () => {
  it('accepts the defaults', () => {
    expect(validateAiSettings(DEFAULT_AI_SETTINGS)).toEqual([]);
  });

  it('flags a remote backend that has no URL', () => {
    const s = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.transcription.kind', 'remote');
    expect(validateAiSettings(s)).toHaveLength(1);
    expect(validateAiSettings(setAiSetting(s, 'ai.transcription.url', 'http://x:1'))).toEqual([]);
  });
});

describe('normaliseAiSettings', () => {
  it('turns nothing, an empty object or junk into the defaults', () => {
    expect(normaliseAiSettings(undefined)).toEqual(DEFAULT_AI_SETTINGS);
    expect(normaliseAiSettings({})).toEqual(DEFAULT_AI_SETTINGS);
    expect(normaliseAiSettings('x')).toEqual(DEFAULT_AI_SETTINGS);
  });

  it('keeps valid stored values and repairs invalid ones field by field', () => {
    const out = normaliseAiSettings({
      transcription: { kind: 'remote', url: 'http://a:1', language: 5 },
      fallback: { enabled: false, afterSeconds: -1, retrySeconds: 7 },
      bogus: true,
    });
    expect(out.transcription).toMatchObject({ kind: 'remote', url: 'http://a:1', language: 'en' });
    expect(out.fallback).toEqual({
      enabled: false,
      afterSeconds: 600,
      retrySeconds: 7,
      maxLocalMinutes: null,
    });
  });

  it('normalises a missing or junk ai.fallback.max-local-minutes to the default (no limit)', () => {
    expect(normaliseAiSettings({ fallback: {} }).fallback.maxLocalMinutes).toBeNull();
    expect(
      normaliseAiSettings({ fallback: { maxLocalMinutes: 'lots' } }).fallback.maxLocalMinutes,
    ).toBeNull();
  });

  it('keeps a stored numeric cap, and a stored null, as they are', () => {
    expect(
      normaliseAiSettings({ fallback: { maxLocalMinutes: 45 } }).fallback.maxLocalMinutes,
    ).toBe(45);
    expect(
      normaliseAiSettings({ fallback: { maxLocalMinutes: null } }).fallback.maxLocalMinutes,
    ).toBeNull();
  });
});

describe('the tale settings', () => {
  it('start at default length, default content and every storyteller offered', () => {
    expect(DEFAULT_AI_SETTINGS.tale).toEqual({
      length: 'default',
      content: 'default',
      storytellersOff: [],
    });
  });

  it('take the three lengths and the three content levels, and refuse anything else', () => {
    let s = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.tale.length', 'short');
    s = setAiSetting(s, 'ai.tale.content', 'Clean');
    expect(s.tale).toMatchObject({ length: 'short', content: 'clean' });
    expect(() => setAiSetting(s, 'ai.tale.length', 'huge')).toThrow(SettingError);
    expect(() => setAiSetting(s, 'ai.tale.content', 'rude')).toThrow(SettingError);
  });

  it('turn a storyteller off and on again, but never the Tavern Bard', () => {
    let s = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.storyteller.drunken', 'off');
    s = setAiSetting(s, 'ai.storyteller.dry', 'off');
    expect(s.tale.storytellersOff).toEqual(['drunken', 'dry']);
    expect(offeredBards(s.tale.storytellersOff)).toEqual(['tavern', 'sarcastic', 'bored']);
    s = setAiSetting(s, 'ai.storyteller.drunken', 'on');
    expect(s.tale.storytellersOff).toEqual(['dry']);
    expect(() => setAiSetting(s, 'ai.storyteller.tavern', 'off')).toThrow(/cannot be turned off/);
    expect(setAiSetting(s, 'ai.storyteller.tavern', 'on').tale.storytellersOff).toEqual(['dry']);
  });

  it("fall back to the Tavern Bard when the campaign's storyteller is off", () => {
    expect(effectiveBard('drunken', ['drunken'])).toBe('tavern');
    expect(effectiveBard('drunken', [])).toBe('drunken');
    expect(effectiveBard('tavern', ['tavern' as never])).toBe('tavern');
  });

  it('repair stored junk, and never keep the Tavern Bard off', () => {
    const out = normaliseAiSettings({
      tale: { length: 'giant', content: 'graphic', storytellersOff: ['tavern', 'bored', 'nope'] },
    });
    expect(out.tale).toEqual({ length: 'default', content: 'graphic', storytellersOff: ['bored'] });
  });

  it('pause local processing while a table records: off by default, settable, repaired when junk', () => {
    expect(DEFAULT_AI_SETTINGS.processing.pauseWhileRecording).toBe(false);
    const on = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.pause-while-recording', 'true');
    expect(on.processing.pauseWhileRecording).toBe(true);
    expect(() => setAiSetting(on, 'ai.pause-while-recording', 'sometimes')).toThrow(SettingError);
    expect(normaliseAiSettings({}).processing.pauseWhileRecording).toBe(false);
    expect(
      normaliseAiSettings({ processing: { pauseWhileRecording: 'yes' } }).processing
        .pauseWhileRecording,
    ).toBe(false);
  });

  it('sets ai.processing.active-concurrency', () => {
    const next = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.processing.active-concurrency', '3');
    expect(next.processing.activeConcurrency).toBe(3);
  });

  it('rejects ai.processing.active-concurrency below 1', () => {
    expect(() =>
      setAiSetting(DEFAULT_AI_SETTINGS, 'ai.processing.active-concurrency', '0'),
    ).toThrow(SettingError);
  });

  it('sets ai.processing.cpu-threshold-percent within 1 to 100', () => {
    const next = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.processing.cpu-threshold-percent', '55');
    expect(next.processing.cpuThresholdPercent).toBe(55);
  });

  it('rejects ai.processing.cpu-threshold-percent above 100', () => {
    expect(() =>
      setAiSetting(DEFAULT_AI_SETTINGS, 'ai.processing.cpu-threshold-percent', '101'),
    ).toThrow(SettingError);
  });

  it('normalises processing settings missing from an older stored record', () => {
    const normalised = normaliseAiSettings({ processing: { pauseWhileRecording: true } });
    expect(normalised.processing.activeConcurrency).toBe(2);
    expect(normalised.processing.cpuThresholdPercent).toBe(70);
  });
});

describe('Recall settings (0.8.0)', () => {
  it('defaults to on, indexing locally with snowflake-arctic-embed:xs at 256 dimensions', () => {
    expect(DEFAULT_AI_SETTINGS.recall).toEqual({
      enabled: true,
      indexing: { kind: 'local', url: null, model: null },
      model: 'snowflake-arctic-embed:xs',
      dimensions: 256,
    });
  });

  it('sets the four Recall keys', () => {
    let s = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.recall.enabled', 'false');
    s = setAiSetting(s, 'ai.recall.indexing', 'remote');
    s = setAiSetting(s, 'ai.recall.indexing.url', 'http://gaming-pc:11434/');
    s = setAiSetting(s, 'ai.recall.indexing.model', 'nomic-embed-text:v1.5');
    expect(s.recall).toEqual({
      enabled: false,
      indexing: { kind: 'remote', url: 'http://gaming-pc:11434', model: 'nomic-embed-text:v1.5' },
      model: 'snowflake-arctic-embed:xs',
      dimensions: 256,
    });
  });

  it('sets the search model to one of the models it knows how to use', () => {
    const s = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.recall.model', 'nomic-embed-text');
    expect(s.recall.model).toBe('nomic-embed-text');
    expect(setAiSetting(s, 'ai.recall.model', 'snowflake-arctic-embed:xs').recall.model).toBe(
      'snowflake-arctic-embed:xs',
    );
    expect(() => setAiSetting(s, 'ai.recall.model', 'llama3.1:8b')).toThrow(
      /snowflake-arctic-embed:xs or nomic-embed-text/,
    );
  });

  it('flags remote indexing without a URL', () => {
    const s = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.recall.indexing', 'remote');
    expect(validateAiSettings(s).join(' ')).toMatch(/ai\.recall\.indexing\.url/);
  });

  it('reads old stored settings with no recall section as the defaults', () => {
    const { recall: _, ...old } = DEFAULT_AI_SETTINGS;
    expect(normaliseAiSettings(old).recall).toEqual(DEFAULT_AI_SETTINGS.recall);
  });
});
