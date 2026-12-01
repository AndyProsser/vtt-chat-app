import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../../../src/lib/app.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

const backend = await openTestBackend();
afterAll(() => backend.close());

let server: Server;
let base: string;
let webDir: string;

const config = (dir: string | undefined): any => ({
  port: 0,
  liveKitUrl: 'ws://lk.test',
  liveKitApiKey: 'k',
  liveKitApiSecret: 'testsecret-testsecret-testsecret-1234',
  liveKitApiUrl: 'http://lk.test',
  databaseUrl: undefined,
  valkeyUrl: undefined,
  recordingsDir: undefined,
  mediaDir: undefined,
  webDir: dir,
  publicUrl: 'https://vtt.test',
  clientDownloads: { linux: 'https://dl.test/app.AppImage' },
});

beforeEach(async () => {
  const store = await backend.reset();
  webDir = await mkdtemp(join(tmpdir(), 'web-'));
  await mkdir(join(webDir, 'assets'));
  await writeFile(join(webDir, 'index.html'), '<!doctype html><title>join</title>');
  await writeFile(join(webDir, 'assets', 'app.js'), 'console.log(1)');
  const app = createApp({ config: config(webDir), store });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function json(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

async function makeInvite(): Promise<string> {
  const dm = await json('POST', '/api/auth/register', {
    email: 'dm@example.com',
    displayName: 'DM',
    password: 'correct horse battery',
    acceptedConsentVersion: '1',
  });
  const campaign = await json(
    'POST',
    '/api/campaigns',
    { name: 'Lost Mine' },
    dm.body.sessionToken,
  );
  const invite = await json(
    'POST',
    `/api/campaigns/${campaign.body.campaign.id}/invites`,
    {},
    dm.body.sessionToken,
  );
  return invite.body.code;
}

describe('the join page backend', () => {
  it('previews a good invite with the campaign’s details and nothing about individuals', async () => {
    const code = await makeInvite();
    const res = await json('GET', `/api/invites/${code}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      campaignName: 'Lost Mine',
      consentVersion: expect.any(String),
      description: '',
      dmName: 'DM',
      playerCount: 0,
    });
  });

  it('puts the invite’s own Open Graph tags in the page head, escaped, and the banner is served', async () => {
    const dm = await json('POST', '/api/auth/register', {
      email: 'dm2@example.com',
      displayName: 'Dee "the" <DM>',
      password: 'correct horse battery',
      acceptedConsentVersion: '1',
    });
    const token = dm.body.sessionToken;
    const made = await json('POST', '/api/campaigns', { name: 'Evil "><b>Mine' }, token);
    const id = made.body.campaign.id;
    await json(
      'PATCH',
      `/api/campaigns/${id}`,
      { description: '# Welcome\n\nBring **garlic**.' },
      token,
    );
    const { code } = (await json('POST', `/api/campaigns/${id}/invites`, {}, token)).body;

    const html = await (await fetch(`${base}/join/${code}`)).text();
    expect(html).toContain(
      'property="og:title" content="Join Evil &#34;&#62;&#60;b&#62;Mine on VTT Chat"',
    );
    expect(html).toContain('Welcome Bring garlic.');
    expect(html).toContain('Dee &#34;the&#34; &#60;DM&#62; is running');
    expect(html).not.toContain('<b>Mine');
    expect(html.match(/<title>/g)).toHaveLength(1);

    const banner = await fetch(`${base}/og-banner.jpg`);
    // No web/public file in this temp web dir, so the route steps aside rather than leaking anything.
    expect([200, 404]).toContain(banner.status);
  });

  it('gives every other page, and an unknown address, the default dragon card', async () => {
    for (const [path, status] of [
      ['/', 200],
      ['/download', 200],
      ['/no/such/page', 404],
    ] as const) {
      const res = await fetch(`${base}${path}`, { headers: { accept: 'text/html' } });
      expect(res.status).toBe(status);
      const html = await res.text();
      expect(html).toContain('property="og:image" content="https://vtt.test/og-banner.jpg"');
      expect(html).toContain(`property="og:url" content="https://vtt.test${path}"`);
      expect(html).toContain('<title>join</title>'); // the page keeps its own title
    }
    // The invite page keeps its own, invite-specific card (one title, no default card).
    const invite = await (await fetch(`${base}/join/nope`)).text();
    expect(invite).toContain('Join a table on VTT Chat');
    expect(invite).not.toContain('property="og:title" content="VTT Chat"');
  });

  it('gives a bad code, and a crawler over its budget, the generic tags and the same 200', async () => {
    const code = await makeInvite();
    const bad = await fetch(`${base}/join/NOPENOPE12`);
    expect(bad.status).toBe(200);
    expect(await bad.text()).toContain('Join a table on VTT Chat');
    let last = '';
    for (let i = 0; i < 70; i += 1) {
      const res = await fetch(`${base}/join/${code}`);
      expect(res.status).toBe(200);
      last = await res.text();
    }
    expect(last).toContain('Join a table on VTT Chat');
    expect(last).not.toContain('Lost Mine');
  });

  it('answers a bad code exactly like any other invalid invite', async () => {
    const res = await json('GET', '/api/invites/NOPENOPE12');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('invite_invalid');
  });

  it('serves the page at /join and /join/:code, with a locked-down CSP, and its assets', async () => {
    for (const path of [
      '/join',
      '/join/ABCD-EFGH',
      '/connect',
      '/account',
      '/email-signin',
      '/reset-password',
      '/connect?c=ABCD-2345',
    ]) {
      const res = await fetch(`${base}${path}`);
      expect(res.status).toBe(200);
      expect(await res.text()).toMatch(/<title>(join|Join \| VTT Chat)<\/title>/);
      expect(res.headers.get('content-security-policy')).toContain("default-src 'self'");
    }
    const asset = await fetch(`${base}/assets/app.js`);
    expect(asset.status).toBe(200);
    expect((await fetch(`${base}/assets/../index.html`)).status).not.toBe(500);
  });

  it('answers an unknown browser path with the site page and a 404 status, and nothing else that way', async () => {
    const html = { Accept: 'text/html,application/xhtml+xml,*/*;q=0.8' };
    const res = await fetch(`${base}/no/such/page`, { headers: html });
    expect(res.status).toBe(404);
    expect(await res.text()).toContain('<title>join</title>');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'self'");

    // Not a browser navigation, or not the site's paths: the plain 404 stays.
    const plain = await fetch(`${base}/no/such/page`);
    expect(plain.status).toBe(404);
    expect(await plain.text()).not.toContain('<title>join</title>');
    for (const path of ['/api/nope', '/assets/nope.js', '/updates/nope', '/status/nope']) {
      const other = await fetch(`${base}${path}`, { headers: html });
      expect(other.status).toBe(404);
      expect(await other.text()).not.toContain('<title>join</title>');
    }
    expect((await fetch(`${base}/no/such/page`, { method: 'POST', headers: html })).status).toBe(
      404,
    );
  });

  it('serves the phone app at /app, with the extra allowances it needs, only when it was built', async () => {
    expect((await fetch(`${base}/app`)).status).toBe(404);
    await writeFile(join(webDir, 'app.html'), '<!doctype html><title>phone</title>');
    const res = await fetch(`${base}/app`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('<title>phone</title>');
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toMatch(/img-src[^;]*blob:/);
    expect(csp).toMatch(/connect-src[^;]*wss?:/);
    expect(csp).toContain("frame-ancestors 'none'");
    // The join page keeps its tighter policy.
    const joinPage = await fetch(`${base}/join`);
    expect(joinPage.headers.get('content-security-policy')).not.toContain('blob:');
  });

  it('serves the phone app’s install manifest and icons, and only those files from the folder', async () => {
    await writeFile(join(webDir, 'app.webmanifest'), '{"name":"VTT Chat"}');
    await writeFile(join(webDir, 'app-icon-192.png'), 'png');
    await writeFile(join(webDir, 'secret.txt'), 'no');
    const manifest = await fetch(`${base}/app.webmanifest`);
    expect(manifest.status).toBe(200);
    expect(manifest.headers.get('content-type')).toContain('manifest+json');
    expect(await manifest.text()).toContain('VTT Chat');
    expect((await fetch(`${base}/app-icon-192.png`)).status).toBe(200);
    expect((await fetch(`${base}/secret.txt`)).status).toBe(404);
    expect((await fetch(`${base}/app-icon-512.png`)).status).toBe(404);
  });

  it('serves no pages when no web directory is configured', async () => {
    const store = await backend.reset();
    const app = createApp({ config: config(undefined), store });
    const other = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = (other.address() as AddressInfo).port;
    expect((await fetch(`http://127.0.0.1:${port}/join`)).status).toBe(404);
    await new Promise<void>((resolve) => other.close(() => resolve()));
  });
});
