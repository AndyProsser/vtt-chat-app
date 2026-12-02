import { describe, expect, it } from 'vitest';

import { parseDeviceInfo } from '../../../src/lib/auth/deviceInfo.js';

const FIREFOX_UBUNTU =
  'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:160.0) Gecko/20100101 Firefox/160.0';
const EDGE_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0';
const SAFARI_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const CHROME_SAMSUNG =
  'Mozilla/5.0 (Linux; Android 12; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36';
const SAFARI_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';

describe('parseDeviceInfo', () => {
  it('reads Firefox on Ubuntu', () => {
    expect(parseDeviceInfo(FIREFOX_UBUNTU)).toEqual({
      os: 'Ubuntu',
      browser: 'Firefox 160',
      kind: 'PC',
    });
  });
  it('reads Edge (not Chrome) on Windows, without guessing 10 from 11', () => {
    expect(parseDeviceInfo(EDGE_WINDOWS)).toEqual({
      os: 'Windows',
      browser: 'Edge 158',
      kind: 'PC',
    });
  });
  it('reads Safari on an iPhone', () => {
    expect(parseDeviceInfo(SAFARI_IPHONE)).toEqual({
      os: 'iOS 18',
      browser: 'Safari 26',
      kind: 'iPhone',
    });
  });
  it('reads Chrome on a Samsung Galaxy', () => {
    expect(parseDeviceInfo(CHROME_SAMSUNG)).toEqual({
      os: 'Android 12',
      browser: 'Chrome 158',
      kind: 'Samsung Galaxy',
    });
  });
  it('reads Safari on a Mac with no OS version (the browser freezes it)', () => {
    expect(parseDeviceInfo(SAFARI_MAC)).toEqual({ os: 'macOS', browser: 'Safari 26', kind: 'PC' });
  });
  it('reads the desktop app’s own agent', () => {
    expect(parseDeviceInfo('vtt-chat-app/0.7.0 (Ubuntu 26.04; x86_64)')).toEqual({
      os: 'Ubuntu 26.04',
      browser: null,
      kind: null,
    });
  });
  it('gives nulls for nothing or nonsense', () => {
    const none = { os: null, browser: null, kind: null };
    expect(parseDeviceInfo(undefined)).toEqual(none);
    expect(parseDeviceInfo('')).toEqual(none);
    expect(parseDeviceInfo('curl/8.5.0')).toEqual(none);
  });
});
