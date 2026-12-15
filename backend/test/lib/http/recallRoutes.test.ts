import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { MemoryPassageStore, type Embedder } from '@vtt-chat-app/ai';
import { DEFAULT_AI_SETTINGS, setAiSetting, type AiSettings } from '@vtt-chat-app/shared';
import express from 'express';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AccountService } from '../../../src/lib/auth/accountService.js';
import { CampaignService } from '../../../src/lib/campaigns/campaignService.js';
import { errorHandler } from '../../../src/lib/http/middleware.js';
import { recallRoutes } from '../../../src/lib/http/recallRoutes.js';
import { MemoryRecallStore } from '../../../src/lib/recall/recallStore.js';
import { RecallService } from '../../../src/lib/recall/recallService.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';

const backend = await openTestBackend();
afterAll(() => backend.close());

const unit = Array.from({ length: 256 }, (_, i) => (i === 0 ? 1 : 0));
const embedder: Embedder = {
  model: 'snowflake-arctic-embed:xs',
  where: 'local',
  embedDocuments: async (t) => t.map(() => unit),
  embedQuery: async () => unit,
};

let server: Server;
let base: string;
let tokens: Record<'dm' | 'pat' | 'former', string>;
let campaignId: string;
let settings: AiSettings;
let passageId: string;

beforeEach(async () => {
  settings = DEFAULT_AI_SETTINGS;
  const store = await backend.reset();
  const accounts = new AccountService({ store });
  const campaigns = new CampaignService({ store });
  tokens = {} as typeof tokens;
  const users: Record<string, Awaited<ReturnType<AccountService['register']>>> = {};
  // `former` registers first: the first account is the Admin, who may create campaigns.
  for (const name of ['former', 'dm', 'pat'] as const) {
    users[name] = await accounts.register({
      email: `${name}@example.com`,
      displayName: name,
      password: 'correct horse battery',
      acceptedConsentVersion: '1',
    });
    tokens[name] = (
      await accounts.signInWithPassword(`${name}@example.com`, 'correct horse battery')
    ).sessionToken;
  }
  // `former` was the DM of this table and handed it over: a player now.
  campaignId = (await campaigns.createCampaign(users.former!, 'Saltmarrow')).id;
  const { code } = await campaigns.createInvite(users.former!, campaignId);
  await campaigns.joinWithInvite(users.dm!, code);
  await campaigns.joinWithInvite(users.pat!, code);
  await campaigns.swapDm(users.former!, campaignId, users.dm!.id);

  const passages = new MemoryPassageStore();
  await passages.replace(campaignId, { source: 'handout', ref: 'h1' }, [
    {
      campaignId,
      source: 'handout',
      recordingId: null,
      atMs: null,
      ref: 'h1',
      label: 'The Skelling map',
      visibility: 'table',
      sourceIds: [],
      text: 'Osric sold the party a forged map.',
      embedding: unit,
      model: 'snowflake-arctic-embed:xs',
    },
  ]);
  await passages.refreshLexemes(campaignId);
  passageId = (await passages.hybrid(campaignId, 'Osric', unit, 'snowflake-arctic-embed:xs', {}))
    .vector[0]!;
  const recall = new MemoryRecallStore();
  recall.indexed.set(campaignId, 'snowflake-arctic-embed:xs');
  const service = new RecallService({
    store,
    passages,
    recall,
    embedder,
    settings: async () => settings,
  });

  const app = express();
  app.use(express.json());
  app.use('/api/campaigns/:campaignId/recall', recallRoutes({ accounts, recall: service }));
  app.use(errorHandler);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/campaigns/${campaignId}/recall`;
});
afterEach(() => new Promise<void>((r) => server.close(() => r())));

const call = (path: string, who: keyof typeof tokens, init: RequestInit = {}) =>
  fetch(`${base}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${tokens[who]}`, 'content-type': 'application/json' },
  });

describe('Recall routes (rows 1, 2)', () => {
  it('answers the DM', async () => {
    const res = await call('?q=Osric', 'dm');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.state).toBe('ready');
    expect(body.passages[0]).toMatchObject({
      source: 'handout',
      label: 'The Skelling map',
      ref: 'h1',
    });
    expect(body.passages[0].snippet).toContain('<mark>Osric</mark>');
  });

  it('refuses a player, and a DM who has handed the table over, without a word of what is there', async () => {
    for (const who of ['pat', 'former'] as const) {
      const res = await call('?q=Osric', who);
      expect(res.status).toBe(403);
      expect(JSON.stringify(await res.json())).not.toContain('Osric');
    }
  });

  it('says so when Recall is off', async () => {
    settings = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.recall.enabled', 'false');
    const res = await call('?q=Osric', 'dm');
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('recall_off');
  });

  it('refuses an odd sessions filter', async () => {
    expect((await call('?q=Osric&sessions=drop%20table', 'dm')).status).toBe(400);
  });

  it('gives a passage in context, and marks it only when asked', async () => {
    const ctx = await call(`/passages/${passageId}`, 'dm');
    expect(ctx.status).toBe(200);
    expect((await ctx.json()).passage.id).toBe(passageId);
    const mark = await call('/marks', 'dm', {
      method: 'POST',
      body: JSON.stringify({ passageId }),
    });
    expect(mark.status).toBe(204);
    const bad = await call('/marks', 'dm', {
      method: 'POST',
      body: JSON.stringify({ passageId, entryId: 'x' }),
    });
    expect(bad.status).toBe(400);
  });
});
