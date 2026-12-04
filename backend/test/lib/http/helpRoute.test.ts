import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createApp } from '../../../src/lib/app.js';
import type { BackendConfig } from '../../../src/lib/config.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';

const backend = await openTestBackend();
const REPO = path.resolve(__dirname, '../../../..');

const CONFIG: BackendConfig = {
  port: 0,
  liveKitUrl: 'ws://lk.test',
  liveKitApiKey: 'k',
  liveKitApiSecret: 's',
  databaseUrl: undefined,
  valkeyUrl: undefined,
  recordingsDir: undefined,
  mediaDir: undefined,
  liveKitApiUrl: 'http://lk.test',
  webDir: undefined,
  clientDownloads: {},
};

let server: Server | undefined;
afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
});

async function serve(helpDir?: string): Promise<string> {
  const store = await backend.reset();
  const app = createApp({ config: { ...CONFIG, ...(helpDir ? { helpDir } : {}) }, store });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
}

describe('the help build (scripts/build-help.sh)', () => {
  it('puts the guides, the install guide, the AppImage script and the pictures where their relative links expect', () => {
    const out = mkdtempSync(path.join(tmpdir(), 'help-build-'));
    execFileSync('bash', [path.join(REPO, 'scripts/build-help.sh'), out]);
    expect(existsSync(path.join(out, 'scripts', 'install-appimage.sh'))).toBe(true);
    for (const guide of [
      'PLAYER-GUIDE.md',
      'DM-GUIDE.md',
      'OPERATOR-GUIDE.md',
      'INSTALLING-THE-APP.md',
    ]) {
      expect(existsSync(path.join(out, 'guides', guide))).toBe(true);
    }
    const player = readFileSync(path.join(out, 'guides', 'PLAYER-GUIDE.md'), 'utf8');
    const picture = /\.\.\/(images\/screens\/[\w.-]+\.png)/.exec(player)?.[1];
    expect(picture).toBeDefined();
    expect(existsSync(path.join(out, picture!))).toBe(true);
  });
});

describe('the help files (/help)', () => {
  const helpDir = () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'help-'));
    mkdirSync(path.join(dir, 'guides'));
    writeFileSync(path.join(dir, 'guides', 'PLAYER-GUIDE.md'), '# Player guide');
    writeFileSync(path.join(dir, 'secret.txt'), 'not a guide');
    return dir;
  };

  it('serves the guides with no sign-in, never cached', async () => {
    const base = await serve(helpDir());
    const res = await fetch(`${base}/help/guides/PLAYER-GUIDE.md`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('# Player guide');
    expect(res.headers.get('cache-control')).toContain('no-cache');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('is off without HELP_DIR, and does not list directories or escape them', async () => {
    expect((await fetch(`${await serve()}/help/guides/PLAYER-GUIDE.md`)).status).toBe(404);
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    const base = await serve(helpDir());
    expect((await fetch(`${base}/help/guides/`)).status).toBe(404);
    expect((await fetch(`${base}/help/..%2f..%2fetc%2fpasswd`)).status).toBe(404);
  });

  it('serves the install guide and the AppImage script from a real build, so the guide never points at GitHub', async () => {
    const out = mkdtempSync(path.join(tmpdir(), 'help-build-'));
    execFileSync('bash', [path.join(REPO, 'scripts/build-help.sh'), out]);
    const base = await serve(out);
    const guide = await fetch(`${base}/help/guides/INSTALLING-THE-APP.md`);
    expect(guide.status).toBe(200);
    expect(await guide.text()).not.toContain('githubusercontent');
    const script = await fetch(`${base}/help/scripts/install-appimage.sh`);
    expect(script.status).toBe(200);
    expect((await script.text()).startsWith('#!')).toBe(true);
    expect(script.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('has real sections in every guide, so each one’s Contents list has something to list', () => {
    for (const guide of [
      'PLAYER-GUIDE.md',
      'DM-GUIDE.md',
      'OPERATOR-GUIDE.md',
      'INSTALLING-THE-APP.md',
    ]) {
      const text = readFileSync(path.join(REPO, 'docs', 'guides', guide), 'utf8');
      const sections = text.split('\n').filter((l) => /^## \S/.test(l));
      expect(sections.length, guide).toBeGreaterThanOrEqual(3);
    }
  });
});
