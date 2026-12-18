import { CampaignService } from '../../src/lib/campaigns/campaignService.js';
import { MemoryConnectionLogStore } from '../../src/lib/realtime/connectionLogStore.js';
import {
  MemoryJobQueue,
  MemoryRecordsStore,
  CANCEL_STOPPED,
  CANCEL_TOO_LATE,
  PROCESS_RECORDING_JOB,
  NO_SPEECH_TEXT,
  TITLE_TALE_JOB,
  type LocalAiStatus,
  type OllamaContextStatus,
} from '@vtt-chat-app/ai';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { ArchiveError } from '../../src/lib/campaigns/campaignArchive.js';
import { AccountService } from '../../src/lib/auth/accountService.js';
import { hashSecret, normaliseShortCode } from '../../src/lib/auth/crypto.js';
import { SignupService } from '../../src/lib/auth/signupService.js';
import { MemoryStore } from '../../src/lib/store/memoryStore.js';
import type { TestRow } from '@vtt-chat-app/shared';

import { runAdmin, type Probe } from '../../src/cli/admin.js';
import { createUi } from '../../src/cli/ui.js';
import { MemoryUsageStore } from '../../src/lib/usage/usageStore.js';
import type { MachineInfo } from '../../src/lib/status/machine.js';

let store: MemoryStore;
let accounts: AccountService;
let signups: SignupService;
let jobs: MemoryJobQueue;
let records: MemoryRecordsStore;
let out: string[];
let err: string[];
let updatesDir: string | undefined;
let recordingsDir: string | undefined;

async function run(
  args: string,
  probes: Probe[] = [],
  extra: Partial<Parameters<typeof runAdmin>[1]> = {},
): Promise<number> {
  return runAdmin(args.split(' ').filter(Boolean), {
    store,
    accounts,
    signups,
    jobs,
    records,
    now: () => 1_000,
    ...(updatesDir ? { updatesDir } : {}),
    ...(recordingsDir ? { recordingsDir } : {}),
    databaseBytes: async () => 5_000_000,
    probes,
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    ...extra,
  });
}

const register = (name: string) =>
  accounts.register({
    email: `${name}@example.com`,
    displayName: name,
    password: 'correct horse battery',
    acceptedConsentVersion: '1',
  });

beforeEach(() => {
  store = new MemoryStore();
  accounts = new AccountService({ store });
  signups = new SignupService({ store, accounts });
  jobs = new MemoryJobQueue();
  records = new MemoryRecordsStore();
  out = [];
  err = [];
  updatesDir = undefined;
  recordingsDir = undefined;
});

describe('help and misuse', () => {
  it('prints usage and exits 2 with no command', async () => {
    expect(await run('')).toBe(2);
    expect(out.join('\n')).toContain('settings set');
  });

  it('rejects an unknown command', async () => {
    expect(await run('frobnicate')).toBe(2);
    expect(err.join('\n')).toContain('unknown command');
  });

  it('shows one group for a group without a command, or with help', async () => {
    expect(await run('campaign')).toBe(2);
    expect(out.join('\n')).toContain('campaign import <file> [--as-new]');
    out = [];
    expect(await run('user help')).toBe(0);
    expect(out.join('\n')).toContain('user revoke-sessions <email>');
    expect(out.join('\n')).not.toContain('campaign list');
  });

  it("names a group's unknown command and shows that group", async () => {
    expect(await run('recording frob')).toBe(2);
    expect(err.join('\n')).toContain('unknown recording command "frob"');
    expect(err.join('\n')).toContain('recording purge --older-than <days>');
  });
});

describe('settings', () => {
  it('shows every setting with its default', async () => {
    expect(await run('settings show')).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('campaign-creation                    closed');
    expect(text).toContain('ai.transcription.kind                local');
    expect(text).toContain('ai.fallback.after-seconds            600');
    expect(text).toContain('ai.fallback.max-local-minutes        none');
  });

  it('shows the Recall settings in their own section (0.8.0)', async () => {
    expect(await run('settings show')).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('Recall');
    expect(text).toContain('ai.recall.enabled                    true');
    expect(text).toContain('ai.recall.indexing                   local');
    expect(text).toContain('ai.recall.model                      snowflake-arctic-embed:xs');
  });

  it('lists the keys it accepts', async () => {
    await run('settings keys');
    expect(out.join('\n')).toContain('ai.fallback.enabled');
  });

  it('changes a core setting and persists it', async () => {
    expect(await run('settings set campaign-creation open')).toBe(0);
    expect((await store.getSettings()).campaignCreation).toBe('open');
    expect(await run('settings set offline-limit-days 14')).toBe(0);
    expect((await store.getSettings()).offlineLimitDays).toBe(14);
  });

  it('sets the end-of-session timings, 0 turning one off', async () => {
    expect((await store.getSettings()).table.stopWhenPausedMinutes).toBe(60);
    expect(await run('settings set recording.stop-when-paused 45')).toBe(0);
    expect(await run('settings set table.alone 0')).toBe(0);
    expect((await store.getSettings()).table).toMatchObject({
      stopWhenPausedMinutes: 45,
      aloneMinutes: 0,
      quietMinutes: 60,
    });
    expect(await run('settings set table.quiet soon')).not.toBe(0);
  });

  it('limits how many tables may record at once: two by default, 0 for no limit', async () => {
    expect((await store.getSettings()).maxRecordingTables).toBe(2);
    expect(await run('settings set recording.max-tables 3')).toBe(0);
    expect((await store.getSettings()).maxRecordingTables).toBe(3);
    expect(await run('settings set recording.max-tables 0')).toBe(0);
    expect((await store.getSettings()).maxRecordingTables).toBe(0);
    expect(await run('settings set recording.max-tables')).toBe(2); // no value: a usage error
    for (const bad of ['-1', 'two', '1.5', '101']) {
      expect(await run(`settings set recording.max-tables ${bad}`)).toBe(1);
    }
    expect((await store.getSettings()).maxRecordingTables).toBe(0);
    out.length = 0;
    await run('settings show');
    expect(out.join('\n')).toMatch(/recording\.max-tables\s+0/);
  });

  it('points the AI backend at a remote GPU box with a local fallback after 5 minutes', async () => {
    await run('settings set ai.transcription.url http://gaming-pc:8080/');
    await run('settings set ai.transcription.kind remote');
    await run('settings set ai.fallback.after-seconds 300');
    const { ai } = await store.getSettings();
    expect(ai.transcription).toMatchObject({ kind: 'remote', url: 'http://gaming-pc:8080' });
    expect(ai.fallback.afterSeconds).toBe(300);
    expect(ai.fallback.enabled).toBe(true);
  });

  it('sets and shows ai.llm.context, or "none" by default', async () => {
    out.length = 0;
    await run('settings show');
    expect(out.join('\n')).toMatch(/ai\.llm\.context\s+none/);
    expect(await run('settings set ai.llm.context 40960')).toBe(0);
    expect((await store.getSettings()).ai.llm.context).toBe(40960);
    out.length = 0;
    await run('settings show');
    expect(out.join('\n')).toMatch(/ai\.llm\.context\s+40960/);
    expect(await run('settings set ai.llm.context -1')).not.toBe(0);
  });

  it('sets and shows ai.llm.fallback-models, or "none" by default (0.8.3)', async () => {
    out.length = 0;
    await run('settings show');
    expect(out.join('\n')).toMatch(/ai\.llm\.fallback-models\s+none/);
    out.length = 0;
    expect(await run('settings set ai.llm.fallback-models qwen3.5:9b,llama3.1:8b')).toBe(0);
    expect(out.join('\n')).toContain('qwen3.5:9b, llama3.1:8b');
    expect((await store.getSettings()).ai.llm.fallbackModels).toEqual([
      'qwen3.5:9b',
      'llama3.1:8b',
    ]);
    out.length = 0;
    await run('settings show');
    expect(out.join('\n')).toMatch(/ai\.llm\.fallback-models\s+qwen3\.5:9b, llama3\.1:8b/);
  });

  it('sets the tale length and content, and turns storytellers off but never the Tavern Bard', async () => {
    expect(await run('settings set ai.tale.length short')).toBe(0);
    expect(await run('settings set ai.tale.content clean')).toBe(0);
    expect(await run('settings set ai.storyteller.drunken off')).toBe(0);
    const { ai } = await store.getSettings();
    expect(ai.tale).toEqual({ length: 'short', content: 'clean', storytellersOff: ['drunken'] });
    expect(await run('settings set ai.storyteller.tavern off')).not.toBe(0);
    expect((await store.getSettings()).ai.tale.storytellersOff).toEqual(['drunken']);
    expect(await run('settings set ai.tale.length enormous')).not.toBe(0);
    out.length = 0;
    await run('settings show');
    expect(out.join('\n')).toMatch(/ai\.tale\.length\s+short/);
    expect(out.join('\n')).toMatch(/ai\.storyteller\.drunken\s+off/);
  });

  it('saves a remote backend with no URL but warns that it is unusable', async () => {
    expect(await run('settings set ai.llm.kind remote')).toBe(0);
    expect(out.join('\n')).toContain('warning');
    expect((await store.getSettings()).ai.llm.kind).toBe('remote');
  });

  it.each([
    'settings set campaign-creation maybe',
    'settings set offline-limit-days 0',
    'settings set offline-limit-days 3.5',
    'settings set ai.fallback.enabled perhaps',
    'settings set ai.transcription.url ftp://x',
    'settings set no.such.key 1',
  ])('rejects %s and changes nothing', async (command) => {
    const before = await store.getSettings();
    expect(await run(command)).toBe(1);
    expect(await store.getSettings()).toEqual(before);
    expect(err.join('\n')).toContain('error:');
  });

  it('asks for a value', async () => {
    expect(await run('settings set campaign-creation')).toBe(2);
  });

  it('keeps a multi-word value together', async () => {
    await run('settings set consent-version 2026 11 text');
    expect((await store.getSettings()).consentVersion).toBe('2026 11 text');
  });
});

describe('users', () => {
  it('lists accounts, marking the first as Admin', async () => {
    await register('alice');
    await register('bob');
    await run('user list');
    const text = out.join('\n');
    expect(text).toMatch(/role\s+email\s+name/);
    expect(text).toMatch(/^ {2}admin\s+alice@example\.com/m);
    expect(text).toMatch(/^ {2}user\s+bob@example\.com/m);
  });

  it('grants and revokes Admin', async () => {
    await register('alice');
    await register('bob');
    expect(await run('user admin bob@example.com grant')).toBe(0);
    expect((await store.getUserByEmail('bob@example.com'))?.isAdmin).toBe(true);
    expect(await run('user admin alice@example.com revoke')).toBe(0);
    expect((await store.getUserByEmail('alice@example.com'))?.isAdmin).toBe(false);
  });

  it('refuses to remove the last Admin', async () => {
    await register('alice');
    expect(await run('user admin alice@example.com revoke')).toBe(1);
    expect(err.join('\n')).toContain('only Admin');
    expect((await store.getUserByEmail('alice@example.com'))?.isAdmin).toBe(true);
  });

  it('is a no-op to grant someone who is already Admin', async () => {
    await register('alice');
    expect(await run('user admin alice@example.com grant')).toBe(0);
    expect(out.join('\n')).toContain('already');
  });

  it('is case-insensitive about the address and rejects an unknown one', async () => {
    await register('alice');
    expect(await run('user admin ALICE@Example.com grant')).toBe(0);
    expect(await run('user admin nobody@example.com grant')).toBe(1);
  });

  it('issues a one-time code that really signs that account in, once', async () => {
    const alice = await register('alice');
    expect(await run('user code alice@example.com')).toBe(0);
    const token = out.at(-1) ?? '';
    expect(token).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(await store.getMagicLinkByHash(hashSecret(normaliseShortCode(token)))).toBeDefined();
    const signedIn = await accounts.redeemMagicLink(token);
    expect(signedIn.user.id).toBe(alice.id);
    await expect(accounts.redeemMagicLink(token)).rejects.toThrow();
  });

  it('creates an account (the first becomes Admin) that signs in with a one-time code, no password', async () => {
    expect(await run('user create first@example.com --name Dungeon Master --accept-consent')).toBe(
      0,
    );
    const [created] = await store.listUsers();
    expect(created).toMatchObject({
      email: 'first@example.com',
      displayName: 'Dungeon Master',
      isAdmin: true,
      passwordHash: null,
    });
    expect(await run('user code first@example.com')).toBe(0);
    const signedIn = await accounts.redeemMagicLink(out.at(-1) ?? '');
    expect(signedIn.user.id).toBe(created?.id);
  });

  it('gives the first Admin a starter campaign as DM, and no one else', async () => {
    await run('user create first@example.com --name First --accept-consent');
    await run('user create second@example.com --name Second --accept-consent');
    const [first, second] = await store.listUsers();
    expect(await store.countCampaigns()).toBe(1);
    expect(await store.listMembershipsForUser(first?.id ?? '')).toMatchObject([{ role: 'dm' }]);
    expect(await store.listMembershipsForUser(second?.id ?? '')).toHaveLength(0);
  });

  it('makes a later account a plain user unless --admin is given, and can add another Admin', async () => {
    await run('user create a@example.com --name A --accept-consent');
    await run('user create b@example.com --name B --accept-consent');
    await run('user create c@example.com --name C --accept-consent --admin');
    const byEmail = Object.fromEntries((await store.listUsers()).map((u) => [u.email, u.isAdmin]));
    expect(byEmail).toEqual({
      'a@example.com': true,
      'b@example.com': false,
      'c@example.com': true,
    });
  });

  it('refuses without --accept-consent, a name, a good address, or a duplicate', async () => {
    expect(await run('user create a@example.com --name A')).toBe(1);
    expect(err.join('\n')).toContain('--accept-consent');
    expect(await run('user create a@example.com --accept-consent')).toBe(2);
    expect(await run('user create not-an-address --name A --accept-consent')).toBe(1);
    await run('user create a@example.com --name A --accept-consent');
    expect(await run('user create a@example.com --name A --accept-consent')).toBe(1);
    expect(await store.countUsers()).toBe(1);
  });

  it('issues a reset code on request and rejects a bad purpose', async () => {
    await register('alice');
    await run('user code alice@example.com reset');
    expect(out.join('\n')).toContain('reset code');
    expect(await run('user code alice@example.com bogus')).toBe(2);
  });

  it('signs an account out everywhere', async () => {
    const alice = await register('alice');
    await accounts.signInWithPassword('alice@example.com', 'correct horse battery');
    expect(await accounts.listSessions(alice.id)).not.toHaveLength(0);
    expect(await run('user revoke-sessions alice@example.com')).toBe(0);
    expect(await accounts.listSessions(alice.id)).toHaveLength(0);
  });

  describe('delete', () => {
    const campaignDmBy = async (userId: string) => {
      await store.putCampaign({
        id: 'camp-1',
        name: 'Sunken Temple',
        description: '',
        createdAt: 1,
        allowJoin: true,
        bard: 'tavern',
      });
      await store.putMembership({
        campaignId: 'camp-1',
        userId,
        role: 'dm',
        activeCharacterId: null,
        suspendedCharacterId: null,
        joinedAt: 1,
      });
      return 'camp-1';
    };
    const joinAsPlayer = async (campaignId: string, userId: string) => {
      await store.putCharacter({
        id: 'char-1',
        userId,
        campaignId,
        name: 'Pip the Bold',
        className: null,
        race: null,
        level: null,
        avatarUrl: null,
        sourceUrl: null,
        syncedAt: null,
        sourceAvatar: null,
        sheet: null,
      });
      await store.putMembership({
        campaignId,
        userId,
        role: 'player',
        activeCharacterId: 'char-1',
        suspendedCharacterId: null,
        joinedAt: 1,
      });
    };

    it('asks for --yes, then removes a player account with its memberships, characters and sign-ins', async () => {
      const alice = await register('alice');
      const pip = await register('pip');
      const campaignId = await campaignDmBy(alice.id);
      await joinAsPlayer(campaignId, pip.id);
      await accounts.signInWithPassword('pip@example.com', 'correct horse battery');

      expect(await run('user delete pip@example.com')).toBe(2);
      expect(out.join('\n')).toContain('1 campaign as a player');
      expect(await store.getUser(pip.id)).toBeDefined();

      expect(await run('user delete pip@example.com --yes')).toBe(0);
      expect(await store.getUser(pip.id)).toBeUndefined();
      expect(await store.listMembershipsForUser(pip.id)).toHaveLength(0);
      expect(await store.listCharacters(pip.id, campaignId)).toHaveLength(0);
      expect(await store.listSessionsForUser(pip.id)).toHaveLength(0);
      expect(await store.listMemberships(campaignId)).toHaveLength(1);
    });

    it('refuses the DM of a campaign, naming it', async () => {
      const alice = await register('alice');
      await register('bob');
      await run('user admin bob@example.com grant');
      await campaignDmBy(alice.id);
      expect(await run('user delete alice@example.com --yes')).toBe(1);
      expect(err.join('\n')).toMatch(/is the DM of "/);
      expect(await store.getUserByEmail('alice@example.com')).toBeDefined();
    });

    it('refuses the last Admin, an unknown address and an unknown option', async () => {
      await register('alice');
      expect(await run('user delete alice@example.com --yes')).toBe(1);
      expect(err.join('\n')).toContain('only Admin');
      expect(await run('user delete nobody@example.com --yes')).toBe(1);
      expect(await run('user delete alice@example.com --force')).toBe(1);
      expect(await run('user delete')).toBe(2);
    });
  });
});

describe('status', () => {
  it('reports every probe and exits 0 when all answer', async () => {
    const probes: Probe[] = [{ name: 'database', run: async () => 'reachable' }];
    expect(await run('status', probes)).toBe(0);
    expect(out.join('\n')).toMatch(/ok\s+database\s+reachable/);
  });

  it('shows a failing probe and exits 1, without hiding the others', async () => {
    const probes: Probe[] = [
      {
        name: 'valkey',
        run: async () => {
          throw new Error('connection refused');
        },
      },
      { name: 'livekit', run: async () => 'answered 200' },
    ];
    expect(await run('status', probes)).toBe(1);
    const text = out.join('\n');
    expect(text).toMatch(/FAIL\s+valkey/);
    expect(text).toContain('connection refused');
    expect(text).toMatch(/ok\s+livekit/);
  });
});

describe('status: the AI context check', () => {
  const localAi = (llmContext: Omit<OllamaContextStatus, 'checkedAt'> | null): LocalAiStatus => ({
    at: 1,
    llm: null,
    whisper: null,
    llmContext: llmContext ? { ...llmContext, checkedAt: 1 } : llmContext,
  });

  it('reports "not checked" on a fresh install, nothing configured, no check reported yet', async () => {
    expect(await run('status', [], { localAi: null })).toBe(0);
    expect(out.join('\n')).toMatch(/warn\s+AI\s+.*not checked/i);
  });

  it('warns "unknown", never ok, when a check found neither signal (one endpoint answered, the other did not)', async () => {
    // Promise.allSettled means `unreachable` is only true when *both* requests fail; a model not yet
    // loaded (/api/ps has nothing to match) plus a failed /api/show (e.g. still downloading) is a real,
    // reachable-but-uninformative result that must never be mistaken for "matches, ok".
    expect(
      await run('status', [], {
        localAi: localAi({ kind: 'local', model: 'qwen3', unreachable: false }),
      }),
    ).toBe(0);
    expect(out.join('\n')).toMatch(/warn\s+AI\s+.*unknown/i);
  });

  it('fails when Ollama is actually serving less than the app assumes (live undershoot)', async () => {
    await run('settings set ai.llm.kind remote');
    await run('settings set ai.llm.url http://gpu:11434');
    await run('settings set ai.llm.model qwen3');
    await run('settings set ai.llm.context 40960');
    expect(
      await run('status', [], {
        localAi: localAi({ kind: 'remote', model: 'qwen3', live: 8192, unreachable: false }),
      }),
    ).toBe(1);
    expect(out.join('\n')).toMatch(/FAIL\s+AI/);
  });

  it('fails when the model cannot serve what is configured, even with no live reading', async () => {
    await run('settings set ai.llm.kind remote');
    await run('settings set ai.llm.url http://gpu:11434');
    await run('settings set ai.llm.model qwen3');
    await run('settings set ai.llm.context 40960');
    expect(
      await run('status', [], {
        localAi: localAi({ kind: 'remote', model: 'qwen3', modelMax: 8192, unreachable: false }),
      }),
    ).toBe(1);
    expect(out.join('\n')).toMatch(/FAIL\s+AI/);
  });

  it("shows how old the worker's check is", async () => {
    expect(
      await run('status', [], {
        now: () => 1_000 + 7 * 60_000, // 7 minutes after the fixed `checkedAt` below
        localAi: {
          at: 1,
          llm: null,
          whisper: null,
          llmContext: {
            kind: 'local',
            model: 'qwen3',
            live: 8192,
            unreachable: false,
            checkedAt: 1_000,
          },
        },
      }),
    ).toBe(0);
    expect(out.join('\n')).toMatch(/AI\s+.*7m/);
  });

  it('warns with both numbers when the model supports more than is configured (the hint)', async () => {
    expect(
      await run('status', [], {
        localAi: localAi({ kind: 'local', model: 'qwen3', modelMax: 131_072, unreachable: false }),
      }),
    ).toBe(0);
    const text = out.join('\n');
    expect(text).toMatch(/warn\s+AI/i);
    expect(text).toContain('131072');
    expect(text).toContain('8192');
  });

  const remote = async (context?: string) => {
    await run('settings set ai.llm.kind remote');
    await run('settings set ai.llm.url http://gpu:11434');
    await run('settings set ai.llm.model qwen3');
    if (context) await run(`settings set ai.llm.context ${context}`);
  };

  it('is ok when a remote server is serving exactly what is configured, though the model could do more', async () => {
    await remote('12288');
    expect(
      await run('status', [], {
        localAi: localAi({
          kind: 'remote',
          model: 'qwen3',
          live: 12288,
          modelMax: 40960,
          unreachable: false,
        }),
      }),
    ).toBe(0);
    const text = out.join('\n');
    expect(text).toMatch(/ok\s+AI\s+context window: 12288 tokens/i);
    expect(text).not.toMatch(/warn\s+AI/i);
  });

  it('says what the server is serving, not what the model could do, when the server offers more than is configured', async () => {
    await remote('8192');
    expect(
      await run('status', [], {
        localAi: localAi({
          kind: 'remote',
          model: 'qwen3',
          live: 12288,
          modelMax: 40960,
          unreachable: false,
        }),
      }),
    ).toBe(0);
    const text = out.join('\n');
    expect(text).toMatch(/warn\s+AI/i);
    expect(text).toMatch(/serving 12288/);
    expect(text).toMatch(/--tune/);
  });

  it('does not offer --tune for a remote model whose window nobody has read, and says what to do instead', async () => {
    await remote('8192');
    expect(
      await run('status', [], {
        localAi: localAi({ kind: 'remote', model: 'qwen3', modelMax: 40960, unreachable: false }),
      }),
    ).toBe(0);
    const text = out.join('\n');
    expect(text).toMatch(/warn\s+AI/i);
    expect(text).not.toMatch(/--tune/);
    expect(text).toMatch(/OLLAMA_CONTEXT_LENGTH/);
  });

  it('says how old a carried-forward reading of the window is', async () => {
    await remote('12288');
    expect(
      await run('status', [], {
        now: () => 1_000 + 3 * 3_600_000,
        localAi: {
          at: 1,
          llm: null,
          whisper: null,
          llmContext: {
            kind: 'remote',
            model: 'qwen3',
            live: 12288,
            liveAt: 1_000,
            unreachable: false,
            checkedAt: 1_000 + 3 * 3_600_000 - 60_000,
          },
        },
      }),
    ).toBe(0);
    expect(out.join('\n')).toMatch(/window read 3h/);
  });

  it('warns "not checked" on a kind mismatch instead of comparing against stale data', async () => {
    await run('settings set ai.llm.kind local');
    expect(
      await run('status', [], {
        localAi: localAi({ kind: 'remote', model: 'qwen3', live: 1, unreachable: false }),
      }),
    ).toBe(0);
    expect(out.join('\n')).toMatch(/warn\s+AI\s+.*not checked/i);
  });

  it('is ok for a Claude model in the table', async () => {
    await run('settings set ai.llm.kind claude');
    await run('settings set ai.llm.model claude-opus-5-5');
    expect(await run('status', [], { localAi: null })).toBe(0);
    expect(out.join('\n')).toMatch(/ok\s+AI/);
  });

  it('warns "unknown" for a Claude model not in the table', async () => {
    await run('settings set ai.llm.kind claude');
    await run('settings set ai.llm.model some-future-model');
    expect(await run('status', [], { localAi: null })).toBe(0);
    expect(out.join('\n')).toMatch(/warn\s+AI\s+.*unknown/i);
  });

  it('never fails for openai, only warns "unknown"', async () => {
    await run('settings set ai.llm.kind openai');
    await run('settings set ai.llm.model gpt-5');
    expect(await run('status', [], { localAi: null })).toBe(0);
    expect(out.join('\n')).toMatch(/warn\s+AI\s+.*unknown/i);
  });

  it('--tune applies the live value when known', async () => {
    await run('settings set ai.llm.kind remote');
    await run('settings set ai.llm.url http://gpu:11434');
    await run('settings set ai.llm.model qwen3');
    expect(
      await run('status --tune', [], {
        localAi: localAi({ kind: 'remote', model: 'qwen3', live: 32_768, unreachable: false }),
      }),
    ).toBe(0);
    expect((await store.getSettings()).ai.llm.context).toBe(32_768);
    expect(out.join('\n')).toContain('32768');
  });

  it('--tune applies modelMax for local when live is not known (model not currently loaded)', async () => {
    // local is safe to tune from modelMax: the worker genuinely sends whatever is configured as num_ctx,
    // so the app's belief and what Ollama is asked for stay in sync (a VRAM/speed question for the
    // operator to judge, not a truncation risk).
    expect(
      await run('status --tune', [], {
        localAi: localAi({ kind: 'local', model: 'qwen3', modelMax: 65_536, unreachable: false }),
      }),
    ).toBe(0);
    expect((await store.getSettings()).ai.llm.context).toBe(65_536);
  });

  it("--tune on remote never applies modelMax: the remote server's own window is what it decides, not the model", async () => {
    // Unlike local, a remote server's real window comes entirely from its own OLLAMA_CONTEXT_LENGTH — the
    // app has no way to make it actually serve the model's trained maximum. Applying modelMax there would
    // trust a number nothing validates, risking the exact silent truncation this feature exists to prevent.
    await run('settings set ai.llm.kind remote');
    await run('settings set ai.llm.url http://gpu:11434');
    await run('settings set ai.llm.model qwen3');
    const before = await store.getSettings();
    expect(
      await run('status --tune', [], {
        localAi: localAi({ kind: 'remote', model: 'qwen3', modelMax: 65_536, unreachable: false }),
      }),
    ).toBe(0);
    expect(await store.getSettings()).toEqual(before);
    expect(out.join('\n')).toMatch(/could not tune/i);
    expect(out.join('\n')).toMatch(/15 minutes/);
    expect(out.join('\n')).toMatch(/ai\.llm\.context/);
  });

  it('--tune run again with nothing changed reports "already matches" and does not write again', async () => {
    await run('settings set ai.llm.kind remote');
    await run('settings set ai.llm.url http://gpu:11434');
    await run('settings set ai.llm.model qwen3');
    const deps = {
      localAi: localAi({ kind: 'remote', model: 'qwen3', live: 32_768, unreachable: false }),
    };
    await run('status --tune', [], deps);
    const after = await store.getSettings();
    out.length = 0;
    expect(await run('status --tune', [], deps)).toBe(0);
    expect(await store.getSettings()).toEqual(after);
    expect(out.join('\n')).toMatch(/already matches/i);
  });

  it('--tune on claude is always a no-op, settings untouched', async () => {
    await run('settings set ai.llm.kind claude');
    await run('settings set ai.llm.model claude-opus-5-5');
    const before = await store.getSettings();
    expect(await run('status --tune', [], { localAi: null })).toBe(0);
    expect(await store.getSettings()).toEqual(before);
    expect(out.join('\n')).toMatch(/nothing to tune/i);
  });

  it('--tune with nothing determined reports it and does not fail the command', async () => {
    expect(await run('status --tune', [], { localAi: null })).toBe(0);
    expect(out.join('\n')).toMatch(/could not tune/i);
  });
});

describe('status: the instance and the machine', () => {
  const machine: MachineInfo = {
    hostname: 'vtt-apps',
    os: 'Linux 6.8.0',
    uptimeSeconds: 3 * 86_400 + 4 * 3600,
    cpu: { cores: 4, model: 'Test CPU', busy: 0.25, load: [0.5, 0.4, 0.3] },
    memory: { totalBytes: 8 * 2 ** 30, usedBytes: 7.6 * 2 ** 30, limited: false },
    disks: [{ label: 'system, recordings', path: '/', use: { totalBytes: 100, freeBytes: 5 } }],
  };

  it('titles the screen with version, host and uptime, and shows CPU, memory and disks as bars', async () => {
    expect(await run('status', [], { machine: async () => machine, version: '0.6.1' })).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('VTT Chat - status  v0.6.1  vtt-apps  up 3d 4h');
    expect(text).toMatch(/ok\s+cpu\s+\[#{5}\.{15}\]\s+25%\s+4 cores, load 0\.50 0\.40 0\.30/);
    // 95 % memory and a nearly full disk are warnings, not failures.
    expect(text).toMatch(/WARN\s+memory\s+\[#{19}\.\]\s+95%/);
    expect(text).toMatch(/WARN\s+disk \(system, recordings\)\s+\[#{19}\.\]\s+95%/);
  });

  it('shows a live recording with its campaign, and failed jobs with the next command', async () => {
    await records.putRecording({
      id: 'r1',
      campaignId: 'c1',
      startedAt: 1_000 - 90 * 60_000,
      stoppedAt: null,
      status: 'recording',
    });
    const job = await jobs.enqueue({ kind: 'k', maxAttempts: 1 }, 1);
    await jobs.claim(1, 60_000);
    await jobs.fail(job.id, 'boom', 1, 1);
    await run('status');
    const text = out.join('\n');
    expect(text).toMatch(/ok\s+recording\s+\* live in c1 for 1h 30m/);
    expect(text).toMatch(
      /WARN\s+AI jobs\s+0 queued, 0 running, 1 failed\s+see: vtt-admin jobs list failed/,
    );
  });

  it('draws colour and graphics on a terminal, and none with --plain', async () => {
    const ui = createUi({ isTTY: true, env: {}, width: 100 });
    await run('status', [{ name: 'database', run: async () => 'reachable' }], { ui });
    expect(out.join('\n')).toContain('\x1b[');
    expect(out.join('\n')).toContain('✔ ok');
    out.length = 0;
    await run('status --plain', [{ name: 'database', run: async () => 'reachable' }], { ui });
    expect(out.join('\n')).not.toContain('\x1b[');
    expect(out.join('\n')).toMatch(/ok\s+database\s+reachable/);
  });
});

describe('jobs and recordings', () => {
  const rec = (id: string, status: 'stopped' | 'recording' | 'failed' = 'stopped') =>
    records.putRecording({
      id,
      campaignId: 'c',
      startedAt: 1_700_000_000_000,
      stoppedAt: 2,
      status,
    });

  it('lists jobs, and filters by state', async () => {
    await jobs.enqueue({ kind: PROCESS_RECORDING_JOB, recordingId: 'r1' }, 1);
    await run('jobs list');
    expect(out.join('\n')).toContain('process-recording');
    out.length = 0;
    await run('jobs list failed');
    expect(out.join('\n')).toContain('no jobs');
    expect(await run('jobs list sideways')).toBe(1);
  });

  it('pauses and resumes the queue, naming a running AI job that finishes first (0.8.4)', async () => {
    const running = await jobs.enqueue({ kind: PROCESS_RECORDING_JOB, recordingId: 'r1' }, 1);
    await jobs.claim(1, 60_000);
    expect(await run('jobs pause')).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('paused');
    expect(text).toContain(`vtt-admin jobs cancel ${running.id}`);
    expect(await jobs.pausedSince()).toBe(1_000);
    out.length = 0;
    await run('jobs list');
    expect(out.join('\n')).toContain('paused since');
    out.length = 0;
    await run('status');
    expect(out.join('\n')).toMatch(/AI jobs\s+paused since/);
    out.length = 0;
    expect(await run('jobs resume')).toBe(0);
    expect(out.join('\n')).toContain('running again');
    expect(await jobs.pausedSince()).toBeUndefined();
    out.length = 0;
    await run('jobs resume');
    expect(out.join('\n')).toContain('was not paused');
  });

  it('clears finished jobs older than the days given, keeping the newest (0.8.4)', async () => {
    for (const kind of ['a', 'b', 'c']) {
      const j = await jobs.enqueue({ kind }, 1);
      await jobs.claim(1, 60_000);
      await jobs.complete(j.id, 500);
    }
    expect(await run('jobs clear')).toBe(0);
    expect(out.join('\n')).toContain('removed 0 finished jobs');
    expect(await jobs.list()).toHaveLength(3);
    out.length = 0;
    expect(await run('jobs clear --older-than 0')).toBe(0);
    expect(out.join('\n')).toContain('removed 2 finished jobs');
    expect(await jobs.list()).toHaveLength(1);
    expect(await run('jobs clear --older-than soon')).toBe(1);
    expect(await run('jobs clear soon')).toBe(2);
  });

  it('keeps a failed session job that holds its table back, and says so', async () => {
    const j = await jobs.enqueue(
      { kind: PROCESS_RECORDING_JOB, recordingId: 'r1', maxAttempts: 1 },
      1,
    );
    await jobs.claim(1, 60_000);
    await jobs.fail(j.id, 'boom', 2, 2);
    const later = await jobs.enqueue({ kind: 'a' }, 3);
    await jobs.claim(3, 60_000);
    await jobs.complete(later.id, 4);
    expect(await run('jobs clear --older-than 0')).toBe(0);
    expect(out.join('\n')).toContain('kept 1 failed session job');
    expect(await jobs.get(j.id)).toBeDefined();
  });

  it('shows what a job used of Claude, with an estimated cost', async () => {
    const job = await jobs.enqueue({ kind: PROCESS_RECORDING_JOB, recordingId: 'r1' }, 1);
    jobs.jobs.get(job.id)!.usage = {
      model: 'claude-sonnet-5-5',
      inputTokens: 110_000,
      outputTokens: 10_000,
      calls: 8,
    };
    await run('jobs list');
    expect(out.join('\n')).toContain('claude-sonnet-5-5 110k in / 10k out, about $0.32');
  });

  it('names the models a job used, so a tale can be traced to the model that wrote it', async () => {
    const job = await jobs.enqueue({ kind: PROCESS_RECORDING_JOB, recordingId: 'r1' }, 1);
    jobs.jobs.get(job.id)!.models = {
      transcription: 'large-v3-turbo (remote)',
      scribe: 'qwen3:8b (remote)',
      bard: 'qwen3:8b (remote)',
    };
    await run('jobs list');
    const text = out.join('\n');
    expect(text).toContain('qwen3:8b (remote)');
    expect(text).toContain('large-v3-turbo (remote)');
  });

  it('says in jobs list when the local model did the work because the remote could not be reached', async () => {
    const job = await jobs.enqueue({ kind: PROCESS_RECORDING_JOB, recordingId: 'r1' }, 1);
    jobs.jobs.get(job.id)!.models = {
      transcription: 'Whisper (local)',
      scribe: 'qwen3:4b (local)',
      bard: 'qwen3:4b (local)',
      fellBack: ['llm'],
    };
    await run('jobs list');
    expect(out.join('\n')).toMatch(/fell back/i);
  });

  it('says in status which models wrote the last tale', async () => {
    const job = await jobs.enqueue({ kind: PROCESS_RECORDING_JOB, recordingId: 'r1' }, 1);
    await jobs.claim(2, 1000);
    await jobs.complete(job.id, 3);
    jobs.jobs.get(job.id)!.models = {
      transcription: 'large-v3-turbo (remote)',
      scribe: 'qwen3:8b (remote)',
      bard: 'gemma3:12b (remote)',
    };
    expect(await run('status')).toBe(0);
    const text = out.join('\n');
    expect(text).toMatch(/last tale/i);
    expect(text).toContain('qwen3:8b (remote)');
    expect(text).toContain('gemma3:12b (remote)');
  });

  it('says nothing about models in status when no job has recorded any', async () => {
    expect(await run('status')).toBe(0);
    expect(out.join('\n')).not.toMatch(/last tale/i);
  });

  it('puts a failed job back in the queue and the recording back to stopped', async () => {
    await rec('r1', 'failed');
    const job = await jobs.enqueue(
      { kind: PROCESS_RECORDING_JOB, recordingId: 'r1', maxAttempts: 1 },
      1,
    );
    await jobs.claim(2, 1000);
    await jobs.fail(job.id, 'whisper down', 3, 4);
    expect(await run(`jobs retry ${job.id}`)).toBe(0);
    expect((await jobs.get(job.id))?.state).toBe('queued');
    expect((await records.getRecording('r1'))?.status).toBe('stopped');
  });

  it('releases a failed job so later sessions of its table are not held back, and only a failed job', async () => {
    const job = await jobs.enqueue(
      { kind: PROCESS_RECORDING_JOB, recordingId: 'r1', maxAttempts: 1 },
      1,
    );
    expect(await run(`jobs release ${job.id}`)).toBe(1); // still queued: nothing to release
    await jobs.claim(2, 1000);
    await jobs.fail(job.id, 'whisper down', 3, 4);
    out.length = 0;
    expect(await run('jobs list')).toBe(0);
    expect(out.join('\n')).toContain('jobs release <job-id>');
    expect(await run(`jobs release ${job.id}`)).toBe(0);
    expect(out.join('\n')).toContain('no longer holds back the later sessions');
    expect((await jobs.get(job.id))?.released).toBe(true);
    expect(await run('jobs release')).toBe(2);
  });

  it('refuses to retry a job that has not failed', async () => {
    const job = await jobs.enqueue({ kind: 'k' }, 1);
    expect(await run(`jobs retry ${job.id}`)).toBe(1);
  });

  /** A running job on a live lease (the tests' clock reads 1 000). */
  const running = async (recordingId = 'r1') => {
    const job = await jobs.enqueue({ kind: PROCESS_RECORDING_JOB, recordingId }, 1);
    await jobs.claim(1, 60_000);
    return job;
  };
  /** The worker, simulated: it notices the cancel the first time the command waits, and lets go of the job. */
  const workerLetsGo =
    (id: () => string, word = CANCEL_STOPPED) =>
    async () => {
      await jobs.setProgress(id(), word, 2);
      if (word === CANCEL_STOPPED) await records.setRecordingStatus('r1', 'failed');
    };

  describe('cancel (0.8.3)', () => {
    it('cancels a queued job at once and marks its recording failed, as no worker holds it', async () => {
      await rec('r1');
      const job = await jobs.enqueue({ kind: PROCESS_RECORDING_JOB, recordingId: 'r1' }, 1);
      expect(await run(`jobs cancel ${job.id}`)).toBe(0);
      expect((await jobs.get(job.id))?.state).toBe('cancelled');
      expect((await records.getRecording('r1'))?.status).toBe('failed');
      expect(out.join('\n')).toMatch(/cancelled/);
    });

    it('cancels a running job and waits for the worker to let go of it', async () => {
      await rec('r1');
      const job = await running();
      let waits = 0;
      const code = await run(`jobs cancel ${job.id}`, [], {
        sleep: async () => {
          waits++;
          await workerLetsGo(() => job.id)();
        },
      });
      expect(code).toBe(0);
      expect(waits).toBeGreaterThan(0);
      expect((await jobs.get(job.id))?.state).toBe('cancelled');
      expect(out.join('\n')).toMatch(/stopped/);
    });

    it('leaves a recording processed when the job had finished its work as the cancel arrived', async () => {
      await rec('r1');
      const job = await running();
      await records.setRecordingStatus('r1', 'processed');
      await run(`jobs cancel ${job.id}`, [], {
        sleep: workerLetsGo(() => job.id, CANCEL_TOO_LATE),
      });
      expect((await records.getRecording('r1'))?.status).toBe('processed');
      expect(out.join('\n')).toMatch(/already finished/);
    });

    it('says so, and still counts the cancel, when the worker does not let go in time', async () => {
      const job = await running();
      const code = await run(`jobs cancel ${job.id}`, [], {
        sleep: async () => undefined,
        jobStopWaitSeconds: 4,
      });
      expect(code).toBe(0);
      expect((await jobs.get(job.id))?.state).toBe('cancelled');
      expect(out.join('\n')).toMatch(/has not stopped it yet/);
    });

    it('refuses a job that is not queued or running, an unknown one, and no id', async () => {
      const job = await jobs.enqueue({ kind: 'k' }, 1);
      await jobs.claim(1, 60_000);
      await jobs.complete(job.id, 2);
      expect(await run(`jobs cancel ${job.id}`)).toBe(1);
      expect(await run('jobs cancel nope')).toBe(1);
      expect(await run('jobs cancel')).toBe(2);
    });

    it('lists cancelled jobs', async () => {
      const job = await jobs.enqueue({ kind: 'k' }, 1);
      await jobs.cancel(job.id, 2);
      expect(await run('jobs list cancelled')).toBe(0);
      expect(out.join('\n')).toContain(job.id);
    });
  });

  describe('restart (0.8.3)', () => {
    it('queues a failed job again as a new job, from the start, and the recording back to stopped', async () => {
      await rec('r1', 'failed');
      const job = await jobs.enqueue(
        { kind: PROCESS_RECORDING_JOB, recordingId: 'r1', maxAttempts: 1 },
        1,
      );
      await jobs.claim(2, 1000);
      await jobs.fail(job.id, 'whisper down', 3, 4);
      expect(await run(`jobs restart ${job.id}`)).toBe(0);
      const queued = await jobs.list(['queued']);
      expect(queued).toHaveLength(1);
      expect(queued[0]?.id).not.toBe(job.id);
      expect(queued[0]?.recordingId).toBe('r1');
      expect(queued[0]?.kind).toBe(PROCESS_RECORDING_JOB);
      expect((await records.getRecording('r1'))?.status).toBe('stopped');
      expect(out.join('\n')).toContain(queued[0]!.id);
    });

    it('cancels a running job, waits for the worker to let go, then queues a new one', async () => {
      await rec('r1');
      const job = await running();
      const code = await run(`jobs restart ${job.id}`, [], { sleep: workerLetsGo(() => job.id) });
      expect(code).toBe(0);
      expect((await jobs.get(job.id))?.state).toBe('cancelled');
      expect(await jobs.list(['queued'])).toHaveLength(1);
      expect((await records.getRecording('r1'))?.status).toBe('stopped');
    });

    it('queues nothing while the old job may still be running', async () => {
      const job = await running();
      const code = await run(`jobs restart ${job.id}`, [], {
        sleep: async () => undefined,
        jobStopWaitSeconds: 4,
      });
      expect(code).toBe(1);
      expect(await jobs.list(['queued'])).toHaveLength(0);
      expect(err.join('\n')).toMatch(/run the same command again/);
    });

    it('sends a finished job to recording reprocess instead', async () => {
      const job = await jobs.enqueue({ kind: PROCESS_RECORDING_JOB, recordingId: 'r1' }, 1);
      await jobs.claim(1, 60_000);
      await jobs.complete(job.id, 2);
      expect(await run(`jobs restart ${job.id}`)).toBe(1);
      expect(err.join('\n')).toMatch(/recording reprocess/);
      expect(await run('jobs restart')).toBe(2);
    });
  });

  describe('show (0.8.3)', () => {
    it('shows one job: its recording, state, tries, what it is doing now, its models and last error', async () => {
      await rec('r1');
      const job = await running();
      await jobs.setProgress(job.id, 'r1: taking notes (part 2)', 900);
      jobs.jobs.get(job.id)!.models = { transcription: 'large-v3-turbo (remote)' };
      jobs.jobs.get(job.id)!.lastError = 'ollama stalled';
      expect(await run(`jobs show ${job.id}`)).toBe(0);
      const text = out.join('\n');
      expect(text).toContain(job.id);
      expect(text).toContain('r1');
      expect(text).toContain('running');
      expect(text).toContain('taking notes (part 2)');
      expect(text).toContain('large-v3-turbo (remote)');
      expect(text).toContain('ollama stalled');
      expect(text).toMatch(/1\/5/);
    });

    it('refuses an unknown job and no id', async () => {
      expect(await run('jobs show nope')).toBe(1);
      expect(await run('jobs show')).toBe(2);
    });
  });

  it('lists recordings with their status and track count', async () => {
    await rec('r1');
    await run('recording list');
    expect(out.join('\n')).toMatch(/r1\s+stopped\s+2023-11-14 \d\d:\d\d\s+.*0 tracks/);
  });

  it('reprocess clears summaries only, by default, and queues one job', async () => {
    await rec('r1', 'failed');
    await records.putTrack({
      id: 't',
      recordingId: 'r1',
      speakerId: 'a',
      speakerName: 'A',
      filePath: '/a.ogg',
      startOffsetMs: 0,
      private: false,
      transcribedAt: 5,
    });
    await records.putSummary({
      recordingId: 'r1',
      kind: 'session',
      subject: '',
      visibility: 'members',
      text: 'old',
      modelCalls: 1,
      createdAt: 1,
    });
    expect(await run('recording reprocess r1')).toBe(0);
    expect(await records.getSummary('r1', 'session', '')).toBeUndefined();
    expect((await records.listTracks('r1'))[0]?.transcribedAt).toBe(5); // transcript kept
    expect(await jobs.list(['queued'])).toHaveLength(1);
    expect((await records.getRecording('r1'))?.status).toBe('stopped');
  });

  it('queues a title for each processed session whose tale has none, once (0.8.5)', async () => {
    const session = async (id: string, text: string) => {
      await records.putRecording({
        id,
        campaignId: 'c',
        startedAt: 1,
        stoppedAt: 2,
        status: 'processed',
      });
      await records.putSummary({
        recordingId: id,
        kind: 'session',
        subject: '',
        visibility: 'members',
        text,
        modelCalls: 1,
        createdAt: 1,
      });
    };
    await session('untitled', 'The bell rang.');
    await session('titled', '# The Sunken Bell\n\nThe bell rang.');
    await session('silent', NO_SPEECH_TEXT);
    await rec('r1'); // stopped, not processed yet: the job that processes it titles it

    expect(await run('recording title')).toBe(0);
    expect(await run('recording title')).toBe(0);
    expect((await jobs.list()).map((j) => [j.kind, j.recordingId])).toEqual([
      [TITLE_TALE_JOB, 'untitled'],
    ]);
  });

  it('says why one session needs no title (0.8.5)', async () => {
    await rec('r1');
    expect(await run('recording title r1')).toBe(1);
    expect(err.join('\n')).toMatch(/not been processed/);
    expect(await run('recording title nope')).toBe(1);
    expect(await jobs.list()).toHaveLength(0);
  });

  it('lists whether each recording still has its audio', async () => {
    await rec('r1', 'stopped');
    await records.putTrack({
      id: 't',
      recordingId: 'r1',
      speakerId: 'a',
      speakerName: 'A',
      filePath: '/a.ogg',
      startOffsetMs: 0,
      private: false,
      transcribedAt: 5,
    });
    await run('recording list');
    expect(out.join('\n')).toMatch(/1 track\s+audio kept/);
    await records.markTrackPurged('t', 9);
    out.length = 0;
    await run('recording list');
    expect(out.join('\n')).toContain('audio purged');
  });

  it("purge queues the deletion of one processed recording's raw audio, and refuses an unfinished one", async () => {
    await rec('r1', 'stopped');
    expect(await run('recording purge r1')).toBe(1);
    expect(err.join('\n')).toContain('not been processed');
    await records.setRecordingStatus('r1', 'processed');
    expect(await run('recording purge r1')).toBe(0);
    expect((await jobs.list(['queued'])).map((j) => [j.kind, j.recordingId])).toEqual([
      ['purge-recording', 'r1'],
    ]);
  });

  it('purge --older-than queues every processed recording past that age with audio left', async () => {
    const day = 86_400_000;
    await records.putRecording({
      id: 'old',
      campaignId: 'c',
      startedAt: -41 * day,
      stoppedAt: -40 * day, // the harness clock is 1000 ms: this is long before the cutoff
      status: 'processed',
    });
    await records.putTrack({
      id: 'o1',
      recordingId: 'old',
      speakerId: 'a',
      speakerName: 'A',
      filePath: '/o.ogg',
      startOffsetMs: 0,
      private: false,
      transcribedAt: 1,
    });
    expect(await run('recording purge --older-than 30')).toBe(0);
    expect(out.join('\n')).toContain('queued 1');
    expect(await jobs.list(['queued'])).toHaveLength(1);
    expect(await run('recording purge --older-than nope')).toBe(1);
  });

  it('reprocess --retranscribe is refused once the audio has been purged, but a summary redo is not', async () => {
    await rec('r1', 'stopped');
    await records.putTrack({
      id: 't',
      recordingId: 'r1',
      speakerId: 'a',
      speakerName: 'A',
      filePath: '/a.ogg',
      startOffsetMs: 0,
      private: false,
      transcribedAt: 5,
      purgedAt: 9,
    });
    expect(await run('recording reprocess r1 --retranscribe')).toBe(1);
    expect(err.join('\n')).toContain('purged');
    expect(await run('recording reprocess r1')).toBe(0);
  });

  it('reprocess --retranscribe also forgets the transcripts', async () => {
    await rec('r1');
    await records.putTrack({
      id: 't',
      recordingId: 'r1',
      speakerId: 'a',
      speakerName: 'A',
      filePath: '/a.ogg',
      startOffsetMs: 0,
      private: false,
      transcribedAt: 5,
    });
    await run('recording reprocess r1 --retranscribe');
    expect((await records.listTracks('r1'))[0]?.transcribedAt).toBeNull();
  });

  it('will not reprocess a recording that is still being recorded, or one that does not exist', async () => {
    await rec('live', 'recording');
    expect(await run('recording reprocess live')).toBe(1);
    expect(await run('recording reprocess ghost')).toBe(1);
    expect(await jobs.list()).toHaveLength(0);
  });

  it('does not queue a second job when reprocess is run twice', async () => {
    await rec('r1');
    await run('recording reprocess r1');
    await run('recording reprocess r1');
    expect(await jobs.list()).toHaveLength(1);
  });
});

describe('updates', () => {
  function signedRelease(): string {
    const from = mkdtempSync(path.join(tmpdir(), 'rel-'));
    writeFileSync(path.join(from, 'App_0.3.0_amd64.AppImage'), 'bin');
    writeFileSync(path.join(from, 'App_0.3.0_amd64.AppImage.sig'), 'SIG');
    return from;
  }

  it('publishes a signed release into UPDATES_DIR and says which platforms', async () => {
    updatesDir = mkdtempSync(path.join(tmpdir(), 'upd-'));
    const code = await run(
      `updates publish ${signedRelease()} --version 0.3.0 --base-url https://h.example/updates`,
    );
    expect(code).toBe(0);
    expect(out.join('\n')).toContain('linux-x86_64');
    const latest = JSON.parse(readFileSync(path.join(updatesDir, 'latest.json'), 'utf8'));
    expect(latest.platforms['linux-x86_64'].url).toBe(
      'https://h.example/updates/App_0.3.0_amd64.AppImage',
    );
  });

  it('sends a dev build to the dev channel and shows both channels in status', async () => {
    updatesDir = mkdtempSync(path.join(tmpdir(), 'upd-'));
    await run(`updates publish ${signedRelease()} --version 0.3.0 --base-url https://h/updates`);
    expect(
      await run(
        `updates publish ${signedRelease()} --version 0.4.0-dev.1 --base-url https://h/updates`,
      ),
    ).toBe(0);
    expect(out.join('\n')).toContain('dev build');
    out.length = 0;
    await run('updates status');
    expect(out.join('\n')).toMatch(/releases\s+offering 0\.3\.0/);
    expect(out.join('\n')).toMatch(/dev builds\s+offering 0\.4\.0-dev\.1/);
  });

  it('explains what is missing instead of guessing', async () => {
    expect(await run('updates publish somewhere --version 1 --base-url https://h')).toBe(1);
    expect(err.join('\n')).toContain('UPDATES_DIR');
    updatesDir = mkdtempSync(path.join(tmpdir(), 'upd-'));
    expect(await run('updates publish')).toBe(2);
    expect(await run(`updates publish ${signedRelease()} --base-url https://h`)).toBe(2);
    expect(err.join('\n')).toContain('--version');
    expect(await run('updates status')).toBe(0);
    expect(out.join('\n')).toContain('no update published');
  });
});

describe('storage', () => {
  it('shows what the recordings folder holds, the free space, and the database size', async () => {
    recordingsDir = mkdtempSync(path.join(tmpdir(), 'vtt-rec-'));
    writeFileSync(path.join(recordingsDir, 'a.opus'), Buffer.alloc(2048));
    expect(await run('storage')).toBe(0);
    const text = out.join('\n');
    expect(text).toMatch(/recordings\s+2\.0 KB/);
    expect(text).toMatch(/that disk\s+\[[#.]+\]\s+\d+% +[\d.]+ \w+ free of/);
    expect(text).toMatch(/database\s+4\.8 MB/);
  });
  it('says plainly when recordings are not kept on this server', async () => {
    expect(await run('storage')).toBe(0);
    expect(out.join('\n')).toMatch(/recordings\s+not kept on this server/);
  });
});

describe('campaign directory setting', () => {
  it('defaults to on, validates, and shows in settings show and keys', async () => {
    expect((await store.getSettings()).campaignDirectory).toBe('on');
    expect(await run('settings set campaign-directory maybe')).toBe(1);
    expect(await run('settings set campaign-directory off')).toBe(0);
    expect((await store.getSettings()).campaignDirectory).toBe('off');
    out.length = 0;
    await run('settings show');
    expect(out.join('\n')).toContain('campaign-directory                   off');
    out.length = 0;
    await run('settings keys');
    expect(out.join('\n')).toContain('campaign-directory');
  });
});

describe('usage.counters', () => {
  it('defaults to off, validates, and shows in settings show and keys', async () => {
    expect((await store.getSettings()).usageCounters).toBe('off');
    expect(await run('settings set usage.counters maybe')).toBe(1);
    expect(await run('settings set usage.counters on')).toBe(0);
    expect((await store.getSettings()).usageCounters).toBe('on');
    out.length = 0;
    await run('settings show');
    expect(out.join('\n')).toMatch(/usage\.counters\s+on/);
    out.length = 0;
    await run('settings keys');
    expect(out.join('\n')).toContain('usage.counters');
  });
});

describe('audio-purge-next-session', () => {
  it('defaults to off, validates, and shows in settings show and keys', async () => {
    expect((await store.getSettings()).audioPurgeOnNextSession).toBe('off');
    expect(await run('settings set audio-purge-next-session maybe')).toBe(1);
    expect(await run('settings set audio-purge-next-session on')).toBe(0);
    expect((await store.getSettings()).audioPurgeOnNextSession).toBe('on');
    out.length = 0;
    await run('settings show');
    expect(out.join('\n')).toContain('audio-purge-next-session             on');
    out.length = 0;
    await run('settings keys');
    expect(out.join('\n')).toContain('audio-purge-next-session');
  });
});

describe('ai.processing.* concurrency settings', () => {
  it('shows, lists in keys, and echoes a real value (not "(none)") on set', async () => {
    out.length = 0;
    await run('settings show');
    expect(out.join('\n')).toContain('ai.processing.active-concurrency     2');
    expect(out.join('\n')).toContain('ai.processing.cpu-threshold-percent  70');
    out.length = 0;
    await run('settings keys');
    expect(out.join('\n')).toContain('ai.processing.active-concurrency');
    expect(out.join('\n')).toContain('ai.processing.cpu-threshold-percent');
    out.length = 0;
    expect(await run('settings set ai.processing.active-concurrency 4')).toBe(0);
    expect(out.join('\n')).toContain('set ai.processing.active-concurrency = 4');
    expect(out.join('\n')).not.toContain('(none)');
  });
});

describe('signup requests', () => {
  const ask = (email: string, name = 'Visitor', message = '') =>
    signups.submit({ email, displayName: name, message });

  it('is off by default and the setting validates', async () => {
    expect((await store.getSettings()).signupRequests).toBe('off');
    await run('settings show');
    expect(out.join('\n')).toContain('signup.requests                      off');
    expect(await run('settings set signup.requests maybe')).toBe(1);
    expect(await run('settings set signup.requests on')).toBe(0);
    expect((await store.getSettings()).signupRequests).toBe('on');
    out.length = 0;
    await run('settings keys');
    expect(out.join('\n')).toContain('signup.requests');
  });

  it('lists pending requests, and shows the count in status', async () => {
    await run('settings set signup.requests on');
    await ask('Zed@Example.com', 'Zed', 'friend of Sam');
    out.length = 0;
    expect(await run('signup list')).toBe(0);
    const row = out.find((l) => l.includes('Zed')) ?? '';
    expect(row).toContain('<zed@example.com>');
    expect(row).toContain('friend of Sam');
    out.length = 0;
    await run('status');
    expect(out.join('\n')).toMatch(/WARN\s+sign-ups\s+1 request waiting/);
    out.length = 0;
    await run('signup list approved');
    expect(out.join('\n')).toContain('no approved sign-up requests');
    expect(await run('signup list sideways')).toBe(1);
  });

  it('approves by email: makes the account without consent, prints a code that signs in', async () => {
    await run('settings set signup.requests on');
    await ask('zed@example.com', 'Zed');
    out.length = 0;
    expect(await run('signup approve ZED@example.com')).toBe(0);
    expect(out[0]).toBe('approved zed@example.com');
    const code = out.find((l) => /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(l));
    expect(code).toBeDefined();
    expect(out.join('\n')).toContain('side channel');
    const user = await store.getUserByEmail('zed@example.com');
    expect(user).toMatchObject({ isAdmin: false, passwordHash: null });
    const signedIn = await accounts.redeemMagicLink(code!);
    expect(signedIn.needsConsent).toBe(true);
    expect(await store.listSignupRequests('pending')).toEqual([]);
  });

  it('approves by id, rejects by email, and only acts on pending requests', async () => {
    await run('settings set signup.requests on');
    await ask('a@example.com', 'A');
    await ask('b@example.com', 'B');
    const [a] = await store.listSignupRequests('pending');
    expect(await run(`signup approve ${a!.id}`)).toBe(0);
    expect(await run('signup reject b@example.com')).toBe(0);
    expect(await run('signup approve a@example.com')).toBe(1);
    expect(await run('signup reject b@example.com')).toBe(1);
    expect(await run('signup approve')).toBe(2);
    expect((await store.listSignupRequests('rejected')).map((r) => r.email)).toEqual([
      'b@example.com',
    ]);
    expect(await store.getUserByEmail('b@example.com')).toBeUndefined();
  });
});

describe('campaigns', () => {
  const setup = async () => {
    const dm = await register('dana');
    const player = await register('pip');
    const c = {
      id: 'camp-1',
      name: 'Sunken Temple',
      description: '',
      createdAt: 1,
      allowJoin: true,
      bard: 'tavern',
    };
    await store.putCampaign(c);
    await store.putMembership({
      campaignId: c.id,
      userId: dm.id,
      role: 'dm',
      activeCharacterId: null,
      suspendedCharacterId: null,
      joinedAt: 1,
    });
    await store.putMembership({
      campaignId: c.id,
      userId: player.id,
      role: 'player',
      activeCharacterId: null,
      suspendedCharacterId: null,
      joinedAt: 1,
    });
    return c;
  };
  const rec = (id: string, status: 'processed' | 'recording' = 'processed') =>
    records.putRecording({ id, campaignId: 'camp-1', startedAt: 1, stoppedAt: 2, status });

  it('lists campaigns with their DM, players and recordings', async () => {
    await setup();
    await rec('r1');
    expect(await run('campaign list')).toBe(0);
    expect(out.join('\n')).toMatch(/id\s+name\s+DM\s+members\s+recordings/);
    expect(out.join('\n')).toMatch(/camp-1\s+Sunken Temple\s+dana\s+2\s+1$/m);
  });

  it('shows what the campaign has met, and forgets one wrong entry', async () => {
    await setup();
    records.memory.set('camp-1', [
      {
        id: 'm1',
        kind: 'npc',
        name: 'Gary the Grumpy Gnome',
        aliases: ['Gary'],
        gist: 'Sells lanterns.',
        firstRecordingId: null,
        firstSeen: 1,
        lastSeen: 2,
        timesSeen: 3,
      },
    ]);
    expect(await run('memory show camp-1')).toBe(0);
    expect(out.join('\n')).toMatch(/Gary the Grumpy Gnome\s+person\s+Gary\s+Sells lanterns\.\s+3/);
    out = [];
    expect(await run('memory forget camp-1 gary')).toBe(0);
    expect(out.join('\n')).toContain('forgot 1 entry');
    expect(await records.listMemory('camp-1')).toEqual([]);
    expect(await run('memory forget camp-1 gary')).toBe(1);
    expect(await run('memory show nope')).toBe(1);
  });

  it('shows what would go and deletes nothing without --yes', async () => {
    await setup();
    await rec('r1');
    expect(await run('campaign delete camp-1')).toBe(2);
    expect(out.join('\n')).toMatch(/Sunken Temple.*2 member\(s\), 1 recording\(s\)/);
    expect(await store.getCampaign('camp-1')).toBeDefined();
    expect(await jobs.list()).toHaveLength(0);
  });

  it('queues the worker to remove every recording, waits, then deletes the campaign and sweeps its files', async () => {
    await setup();
    await rec('r1');
    await rec('r2');
    let swept = 0;
    const code = await run('campaign delete camp-1 --yes', [], {
      // The worker, simulated: it removes a recording each time the command waits.
      sleep: async () => {
        const queued = await jobs.list(['queued']);
        const next = queued[0];
        if (next?.recordingId) {
          await records.deleteRecording(next.recordingId);
          await jobs.complete(next.id, 5);
        }
      },
      sweepMedia: async () => ++swept + 2,
    });
    expect(code).toBe(0);
    expect(await store.getCampaign('camp-1')).toBeUndefined();
    expect(await store.listMemberships('camp-1')).toEqual([]);
    expect(await records.listRecordingsForCampaign('camp-1')).toEqual([]);
    expect(out.join('\n')).toMatch(/removed 3 handout file\(s\)/);
  });

  it('keeps the campaign and says so when the worker has not removed the recordings in time', async () => {
    await setup();
    await rec('r1');
    const code = await run('campaign delete camp-1 --yes', [], {
      sleep: async () => undefined,
      campaignDeleteWaitSeconds: 4,
    });
    expect(code).toBe(1);
    expect(err.join('\n')).toMatch(/worker has not removed/);
    expect(await store.getCampaign('camp-1')).toBeDefined();
  });

  it('refuses a campaign that is recording, and an unknown one', async () => {
    await setup();
    await rec('r1', 'recording');
    expect(await run('campaign delete camp-1 --yes')).toBe(1);
    expect(err.join('\n')).toMatch(/in progress/);
    expect(await run('campaign delete nope --yes')).toBe(1);
    expect(await store.getCampaign('camp-1')).toBeDefined();
  });

  it('with --cancel-jobs, cancels the jobs of recordings being processed, then deletes (0.8.3)', async () => {
    await setup();
    await records.putRecording({
      id: 'r1',
      campaignId: 'camp-1',
      startedAt: 1,
      stoppedAt: 2,
      status: 'processing',
    });
    const job = await jobs.enqueue({ kind: PROCESS_RECORDING_JOB, recordingId: 'r1' }, 1);
    await jobs.claim(1, 60_000);
    expect(await run('campaign delete camp-1 --yes')).toBe(1);
    expect(err.join('\n')).toMatch(/--cancel-jobs/);
    const code = await run('campaign delete camp-1 --yes --cancel-jobs', [], {
      // The worker, simulated: it lets go of the cancelled job, then removes the recording.
      sleep: async () => {
        if ((await jobs.get(job.id))?.progress !== CANCEL_STOPPED) {
          await jobs.setProgress(job.id, CANCEL_STOPPED, 2);
          await records.setRecordingStatus('r1', 'failed');
          return;
        }
        const next = (await jobs.list(['queued']))[0];
        if (next?.recordingId) {
          await records.deleteRecording(next.recordingId);
          await jobs.complete(next.id, 5);
        }
      },
    });
    expect(code).toBe(0);
    expect((await jobs.get(job.id))?.state).toBe('cancelled');
    expect(await store.getCampaign('camp-1')).toBeUndefined();
  });

  it('refuses a live recording even with --cancel-jobs', async () => {
    await setup();
    await rec('r1', 'recording');
    expect(await run('campaign delete camp-1 --yes --cancel-jobs')).toBe(1);
    expect(err.join('\n')).toMatch(/in progress/);
  });

  it('deletes a campaign with no recordings at once', async () => {
    await setup();
    expect(await run('campaign delete camp-1 --yes')).toBe(0);
    expect(await store.getCampaign('camp-1')).toBeUndefined();
  });
});

describe('campaign export and import', () => {
  const dir = () => mkdtempSync(path.join(tmpdir(), 'vtt-export-'));
  const archiveOps = (unfinished: { id: string; startedAt: number; status: string }[]) => {
    const calls: string[] = [];
    return {
      calls,
      ops: {
        unprocessed: async () => unfinished,
        export: async (id: string, file: string) => {
          calls.push(`export ${id}`);
          writeFileSync(file, 'packed');
          return { bytes: 6, missingMedia: [] as string[] };
        },
        import: async (_file: string, o: { asNew: boolean }) => {
          calls.push(`import asNew=${o.asNew}`);
          return {
            campaignId: 'camp-1',
            name: 'Sunken Temple',
            matched: 1,
            created: [{ id: 'u', email: 'new@example.com', displayName: 'New' }],
            recordings: 2,
            files: 3,
          };
        },
      },
    };
  };
  const seedCampaign = async () => {
    await store.putCampaign({
      id: 'camp-1',
      name: 'Sunken Temple',
      description: '',
      createdAt: 1,
      allowJoin: true,
      bard: 'tavern',
    });
  };

  it('writes the file', async () => {
    await seedCampaign();
    const file = path.join(dir(), 'c');
    const { ops, calls } = archiveOps([]);
    expect(await run(`campaign export camp-1 ${file}`, [], { archive: ops })).toBe(0);
    // the one extension is added
    expect(readFileSync(`${file}.vttcampaign`, 'utf8')).toBe('packed');
    expect(calls).toEqual(['export camp-1']);
  });

  it('warns about a session with no transcript yet, and exports nothing unless told to accept the loss', async () => {
    await seedCampaign();
    const file = path.join(dir(), 'c.vtt');
    const { ops, calls } = archiveOps([{ id: 'r9', startedAt: 5, status: 'processing' }]);
    expect(await run(`campaign export camp-1 ${file}`, [], { archive: ops })).toBe(2);
    expect(out.join('\n')).toMatch(/no transcript or summary yet[\s\S]*r9[\s\S]*--accept-loss/);
    expect(calls).toEqual([]);
    out.length = 0;
    expect(await run(`campaign export camp-1 ${file} --accept-loss`, [], { archive: ops })).toBe(0);
    expect(calls).toEqual(['export camp-1']);
    expect(readFileSync(`${file}.vttcampaign`, 'utf8')).toBe('packed');
  });

  it('refuses an unknown campaign', async () => {
    const { ops } = archiveOps([]);
    expect(
      await run(`campaign export nope ${path.join(dir(), 'c.vtt')}`, [], { archive: ops }),
    ).toBe(1);
  });

  it('imports, and says who got a placeholder account', async () => {
    const file = path.join(dir(), 'c.vtt');
    writeFileSync(file, 'packed');
    const { ops, calls } = archiveOps([]);
    expect(await run(`campaign import ${file} --as-new`, [], { archive: ops })).toBe(0);
    expect(calls).toEqual(['import asNew=true']);
    expect(out.join('\n')).toMatch(/2 recording\(s\), 3 handout file\(s\)[\s\S]*new@example.com/);
    // a file that is not an export is a message and exit 1, not a stack trace
    const bad = {
      ...ops,
      import: async () => {
        throw new ArchiveError('that is not a campaign export file');
      },
    };
    expect(await run(`campaign import ${file}`, [], { archive: bad })).toBe(1);
    expect(err.join('\n')).toMatch(/not a campaign export file/);
  });
});

describe('recording delete', () => {
  it('queues the worker to remove a whole session, and refuses one in progress', async () => {
    await records.putRecording({
      id: 'r1',
      campaignId: 'c',
      startedAt: 1,
      stoppedAt: 2,
      status: 'processed',
    });
    await records.putRecording({
      id: 'r2',
      campaignId: 'c',
      startedAt: 1,
      stoppedAt: null,
      status: 'recording',
    });
    expect(await run('recording delete r1')).toBe(0);
    expect((await jobs.list())[0]).toMatchObject({ kind: 'delete-recording', recordingId: 'r1' });
    expect(await run('recording delete r2')).toBe(1);
    expect(await run('recording delete nope')).toBe(1);
  });
});

describe('test: is everything working?', () => {
  const ok = (name: string): TestRow => ({ badge: 'ok', name, detail: 'fine' });
  const bad = (name: string): TestRow => ({ badge: 'fail', name, detail: 'broken' });

  it('test voice prints what it found and says everything looks good', async () => {
    expect(
      await run('test voice', [], { selfTest: { voice: async () => [ok('LiveKit server')] } }),
    ).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('LiveKit server');
    expect(text).toContain('Everything looks good.');
  });

  it('exits 1 and counts the problems when a check failed', async () => {
    expect(
      await run('test voice', [], {
        selfTest: { voice: async () => [ok('a'), bad('LiveKit keys')] },
      }),
    ).toBe(1);
    expect(out.join('\n')).toContain('1 problem found');
  });

  it('test reach says it is asking a third party, and for which host, before it asks', async () => {
    const asked: string[] = [];
    expect(
      await run('test reach', [], {
        selfTest: {
          publicUrl: 'https://play.example.com',
          reach: async (targets) => {
            asked.push(targets.web.host);
            return [ok('HTTPS (443)')];
          },
        },
      }),
    ).toBe(0);
    expect(asked).toEqual(['play.example.com']);
    const text = out.join('\n');
    expect(text).toMatch(/check-host\.net/);
    expect(text).toContain('play.example.com');
    expect(text.indexOf('check-host.net')).toBeLessThan(text.indexOf('HTTPS (443)'));
  });

  it('test reach says which hosts it asks about when voice is on a different address from the web side', async () => {
    const seen: unknown[] = [];
    await run('test reach', [], {
      selfTest: {
        publicUrl: 'https://play.example.com:8443',
        voiceAddress: '203.0.113.9',
        reach: async (t) => (seen.push(t), [ok('x')]),
      },
    });
    expect(seen).toEqual([
      {
        web: { host: 'play.example.com', scheme: 'https', port: 8443 },
        voice: { host: '203.0.113.9', port: 7881 },
      },
    ]);
    expect(out.join('\n')).toMatch(/play\.example\.com and 203\.0\.113\.9/);
  });

  it('test reach has nothing to check without a public address, and says how to set one', async () => {
    expect(await run('test reach', [], { selfTest: { reach: async () => [ok('x')] } })).toBe(0);
    expect(out.join('\n')).toMatch(/PUBLIC_URL|public address/i);
  });

  it('test ai passes the flags on, and refuses one it does not know', async () => {
    let seen: unknown;
    const ai = async (flags: unknown) => {
      seen = flags;
      return [ok('Whisper (local)')];
    };
    expect(await run('test ai --local --cloud', [], { selfTest: { ai } })).toBe(0);
    expect(seen).toEqual({ local: true, remote: false, cloud: true });
    expect(await run('test ai --everything', [], { selfTest: { ai } })).toBe(2);
  });

  it('test full runs the AI and voice checks, and only asks the outside world when told to', async () => {
    const calls: string[] = [];
    const selfTest = {
      publicUrl: 'https://play.example.com',
      ai: async () => (calls.push('ai'), [ok('Whisper (local)')]),
      voice: async () => (calls.push('voice'), [ok('LiveKit server')]),
      reach: async () => (calls.push('reach'), [ok('HTTPS (443)')]),
    };
    expect(await run('test full', [], { selfTest })).toBe(0);
    expect(calls).toEqual(['ai', 'voice']);
    expect(out.join('\n')).toMatch(/--external/);
    out.length = 0;
    calls.length = 0;
    expect(await run('test full --external', [], { selfTest })).toBe(0);
    expect(calls).toEqual(['ai', 'voice', 'reach']);
  });

  it('test full says AI is tested by the worker when this process cannot test it', async () => {
    expect(
      await run('test full', [], { selfTest: { voice: async () => [ok('LiveKit server')] } }),
    ).toBe(0);
    expect(out.join('\n')).toMatch(/vtt-admin test ai/);
  });

  it('test reach --from asks from those countries first, in either spelling, and refuses a bad one', async () => {
    const seen: (string[] | undefined)[] = [];
    const selfTest = {
      publicUrl: 'https://play.example.com',
      reach: async (_t: unknown, o?: { from: string[] }) => (
        seen.push(o?.from),
        [ok('HTTPS (443)')]
      ),
    };
    expect(await run('test reach --from gb,US', [], { selfTest })).toBe(0);
    expect(await run('test reach --from=au', [], { selfTest })).toBe(0);
    expect(await run('test full --external --from nz', [], { selfTest })).toBe(0);
    expect(seen).toEqual([['gb', 'us'], ['au'], ['nz']]);
    expect(await run('test reach --from', [], { selfTest })).toBe(2);
    expect(await run('test reach --from 123', [], { selfTest })).toBe(2);
    expect(await run('test ai --from gb', [], { selfTest })).toBe(2);
  });

  it('test on its own, or with something else, shows how to use it', async () => {
    expect(await run('test', [], { selfTest: {} })).toBe(2);
    expect(out.join('\n') + err.join('\n')).toMatch(
      /usage: test ai .*test voice.*test reach.*test full/,
    );
    expect(await run('test sideways', [], { selfTest: {} })).toBe(2);
  });

  it('is in the help', async () => {
    await run('help');
    expect(out.join('\n')).toMatch(/test voice/);
  });
});

describe('digest test', () => {
  it('sends a test digest through the mail the server is set up with, and says what it held', async () => {
    const asked: [string, boolean][] = [];
    const digestTest = async (email: string, sample: boolean) => {
      asked.push([email, sample]);
      return {
        kind: 'sent' as const,
        tables: [{ name: 'The Cellar', chat: 3, sessions: 1, summaries: 1 }],
      };
    };
    expect(await run('digest test Ann@Example.com', [], { digestTest })).toBe(0);
    expect(asked).toEqual([['ann@example.com', false]]);
    expect(out.join('\n')).toContain('ann@example.com');
    expect(out.join('\n')).toContain('The Cellar');
    expect(await run('digest test ann@example.com --sample', [], { digestTest })).toBe(0);
    expect(asked[1]).toEqual(['ann@example.com', true]);
  });

  it('says when nothing is new, or there is no such account', async () => {
    expect(
      await run('digest test ann@example.com', [], {
        digestTest: async () => ({ kind: 'nothing-new' as const, tables: [] }),
      }),
    ).toBe(0);
    expect(out.join('\n')).toContain('--sample');
    expect(
      await run('digest test nobody@example.com', [], {
        digestTest: async () => ({ kind: 'no-account' as const, tables: [] }),
      }),
    ).toBe(1);
    expect(err.join('\n')).toContain('no account');
  });

  it('refuses, saying why, when the server has no mail set up, and needs an address', async () => {
    expect(await run('digest test ann@example.com')).toBe(1);
    expect(err.join('\n')).toContain('SMTP_URL');
    err = [];
    expect(await run('digest test')).toBe(2);
    expect(await run('digest')).toBe(2);
    expect(out.join('\n')).toContain('digest test <email> [--sample]');
  });
});

describe('usage', () => {
  const C1 = '11111111-1111-4111-8111-111111111111';
  const C2 = '22222222-2222-4222-8222-222222222222';
  let usage: MemoryUsageStore;
  const runUsage = (args: string) => run(args, [], { usage });
  beforeEach(async () => {
    usage = new MemoryUsageStore();
    const today = new Date(1_000).toISOString().slice(0, 10);
    await usage.add(today, C1, 'recall.search', 12, 3);
    await usage.add(today, C2, 'recall.search', 4, 2);
    await usage.add('1969-12-30', C1, 'recall.search', 1, 1);
    await usage.add(today, C1, 'chat.send', 90, 4);
  });

  it('shows each feature’s uses, its busiest day’s people and the days it was used, and what nobody used', async () => {
    await store.putSettings({ ...(await store.getSettings()), usageCounters: 'on' });
    expect(await runUsage('usage show')).toBe(0);
    const text = out.join('\n');
    expect(text).toMatch(/recall\.search\s+17\s+3\s+2/);
    expect(text).toMatch(/chat\.send\s+90\s+4\s+1/);
    expect(text).toContain('Not used in this time');
    expect(text).toContain('loot.roll');
    const unused = text
      .split('\n')
      .find((l) => l.startsWith('Not used'))!
      .split(': ')[1]!
      .split(', ');
    expect(unused).not.toContain('recall.search');
    expect(unused).not.toContain('chat.send');
  });

  it('can be limited to a campaign and to the last few days', async () => {
    expect(await runUsage(`usage show --campaign ${C2}`)).toBe(0);
    expect(out.join('\n')).toMatch(/recall\.search\s+4\s+2\s+1/);
    expect(out.join('\n')).not.toContain('chat.send  ');
    out.length = 0;
    expect(await runUsage('usage show --days 1')).toBe(0);
    expect(out.join('\n')).toMatch(/recall\.search\s+16\s+/);
  });

  it('says when counting is switched off', async () => {
    expect(await runUsage('usage show')).toBe(0);
    expect(out.join('\n')).toContain('usage.counters is off');
  });

  it('exports every row as CSV, with nothing in it that could name anyone', async () => {
    expect(await runUsage('usage export')).toBe(0);
    expect(out[0]).toBe('day,campaign,feature,uses,people');
    expect(out).toContain(`1970-01-01,${C1},chat.send,90,4`);
    expect(out).toHaveLength(5);
  });

  it('clears everything only when told to', async () => {
    expect(await runUsage('usage clear')).toBe(1);
    expect(await usage.report({ since: '1900-01-01' })).not.toEqual([]);
    expect(await runUsage('usage clear --yes')).toBe(0);
    expect(await usage.report({ since: '1900-01-01' })).toEqual([]);
  });

  it('refuses without a database, and rejects a command it does not have', async () => {
    expect(await run('usage show')).toBe(1);
    expect(err.join('\n')).toContain('database');
    expect(await runUsage('usage nonsense')).toBe(2);
  });
});

describe('connections', () => {
  let log: MemoryConnectionLogStore;
  let campaignId: string;
  let samEmail: string;
  const runConnections = (args: string) => run(args, [], { connections: log });
  beforeEach(async () => {
    log = new MemoryConnectionLogStore();
    const dm = await register('dm');
    const sam = await register('sam');
    samEmail = sam.email;
    campaignId = (await new CampaignService({ store }).createCampaign(dm, 'Table')).id;
    const row = (
      at: number,
      kind: 'sample' | 'online' | 'offline',
      s: [number, number, number] | null,
    ) => ({
      at,
      campaignId,
      userId: sam.id,
      kind,
      rttMs: s?.[0] ?? null,
      jitterMs: s?.[1] ?? null,
      lossPct: s?.[2] ?? null,
    });
    await log.add(row(0, 'online', null));
    await log.add(row(1, 'sample', [600, 80, 12]));
    await log.add(row(2, 'offline', null));
  });

  it('shows each player with their drops and how bad their link was', async () => {
    expect(await runConnections('connections')).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('sam');
    expect(text).toContain('Table');
    expect(text).toMatch(/sam\s+Table\s+offline\s+1\s+1 of 1\s+600 \/ 600/);
  });

  it('shows one person’s drops and bad stretches, by their email', async () => {
    expect(await runConnections(`connections --user ${samEmail}`)).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('came online');
    expect(text).toContain('bad link: 600 ms round trip');
    expect(text).toContain('went offline');
  });

  it('says so when nobody connected in the time asked for, and refuses a window past 7 days', async () => {
    expect(
      await runConnections('connections --campaign 99999999-9999-4999-8999-999999999999'),
    ).toBe(0);
    expect(out.join('\n')).toContain('nobody connected');
    expect(await runConnections('connections --hours 200')).toBe(1);
    expect(err.join('\n')).toContain('1 to 168');
  });

  it('is listed in the help', async () => {
    expect(await run('help')).toBe(0);
    expect(out.join('\n')).toContain('connections [--hours N]');
  });
});
