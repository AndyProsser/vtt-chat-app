// The driver's calls to a server: sign in as the synthetic accounts, set up the campaign, read the results back.
// Passwords are generated, kept in a 0600 file and never printed. Andy's own account is never needed here.

import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { Person } from '../campaign-fixture.ts';
import type { Target } from '../validation/target.ts';
import type { Stress } from './fixture.ts';
import { STATE_DIR, type State } from './state.ts';
import { pendingTerms, type Readback } from './score.ts';

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any -- server JSON, read loosely on purpose

export interface Seat {
  person: Person;
  token: string;
  userId: string;
  isDm: boolean;
}

/**
 * Whether `user list` output holds this exact address. A substring test is not enough: `a@example.com` is the tail
 * of `stress-mira@example.com`, and the cast would skip creating it.
 */
export function accountListed(listOutput: string, email: string): boolean {
  const wanted = email.toLowerCase();
  return listOutput.split(/\s+/).some((word) => word.toLowerCase() === wanted);
}

/** The character a player sits down with, or none when the fixture gives them none (the example fixture does not). */
export function characterBody(person: Person) {
  const c = person.character;
  if (!c) return undefined;
  return { name: c.name, className: c.class, race: c.race, level: c.level ?? 4 };
}

export function client(target: Target) {
  const api = async (method: string, route: string, token?: string, body?: unknown) => {
    const res = await fetch(`${target.apiBase}${route}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(60_000),
    });
    const text = await res.text();
    let parsed: Json = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      /* not JSON */
    }
    return { status: res.status, body: parsed };
  };
  const ok = async (
    method: string,
    route: string,
    token?: string,
    body?: unknown,
  ): Promise<Json> => {
    const r = await api(method, route, token, body);
    if (r.status >= 300)
      throw new Error(`${method} ${route} → ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
    return r.body;
  };
  return { api, ok };
}

/** Signs in every synthetic account, creating any that is missing (a one-time code from the Admin CLI sets the password). */
export async function signIn(target: Target, stress: Stress): Promise<Map<string, Seat>> {
  const { api, ok } = client(target);
  const file = path.join(STATE_DIR, `accounts-${target.label}.json`);
  await mkdir(STATE_DIR, { recursive: true, mode: 0o700 });
  const saved: Record<string, string> = existsSync(file)
    ? (JSON.parse(await readFile(file, 'utf8')) as Record<string, string>)
    : {};
  const cast = stress.campaign.cast;
  const people = [{ p: cast.dm, isDm: true }, ...cast.players.map((p) => ({ p, isDm: false }))];
  const seats = new Map<string, Seat>();
  for (const { p, isDm } of people) {
    const password = (saved[p.email] ??= randomBytes(18).toString('base64url'));
    let login = await api('POST', '/api/auth/login', undefined, { email: p.email, password });
    if (!(login.status === 200 && login.body?.sessionToken)) {
      const users = await target.admin('user', 'list');
      if (!accountListed(users, p.email))
        await target.admin('user', 'create', p.email, '--name', p.name, '--accept-consent');
      const code = (await target.admin('user', 'code', p.email, 'reset'))
        .trim()
        .split('\n')
        .pop()!
        .trim();
      login = {
        status: 200,
        body: await ok('POST', '/api/auth/magic-link/redeem', undefined, {
          token: code,
          newPassword: password,
        }),
      };
    }
    const token = login.body.sessionToken as string;
    const me = await ok('GET', '/api/auth/me', token);
    seats.set(p.name, { person: p, token, userId: me.user.id as string, isDm });
  }
  await writeFile(file, JSON.stringify(saved, null, 2), { mode: 0o600 });
  await chmod(file, 0o600);
  return seats;
}

/** Creates the campaign with the cast, the glossary seed and the DM's notes. Returns the campaign id and an invite code. */
export async function createCampaign(
  target: Target,
  stress: Stress,
  seats: Map<string, Seat>,
): Promise<{ campaignId: string; invite: string }> {
  const { ok } = client(target);
  const cast = stress.campaign.cast;
  const dm = seats.get(cast.dm.name)!;
  const settings = await target.admin('settings', 'show');
  const closed = /campaign-creation\s+closed/.test(settings);
  if (closed) await target.admin('settings', 'set', 'campaign-creation', 'open');
  let campaignId: string;
  try {
    campaignId = (await ok('POST', '/api/campaigns', dm.token, { name: stress.campaign.name }))
      .campaign.id as string;
  } finally {
    if (closed) await target.admin('settings', 'set', 'campaign-creation', 'closed');
  }
  const invite = (await ok('POST', `/api/campaigns/${campaignId}/invites`, dm.token, {}))
    .code as string;
  for (const pl of cast.players) {
    const seat = seats.get(pl.name)!;
    await ok('POST', '/api/campaigns/join', seat.token, { code: invite });
    const body = characterBody(pl);
    if (!body) continue;
    const created = (await ok('POST', `/api/campaigns/${campaignId}/characters`, seat.token, body))
      .character;
    await ok('PUT', `/api/campaigns/${campaignId}/active-character`, seat.token, {
      characterId: created.id,
    });
  }
  for (const g of stress.campaign.glossary)
    await ok('POST', `/api/campaigns/${campaignId}/gm/glossary`, dm.token, g);
  await ok('PUT', `/api/campaigns/${campaignId}/gm/notes`, dm.token, { body: stress.gmNotes });
  // The example fixture names no storyteller: the campaign keeps the server's default.
  if (stress.campaign.storyteller)
    await ok('PATCH', `/api/campaigns/${campaignId}`, dm.token, {
      bard: stress.campaign.storyteller,
    });
  // A fresh invite for Andy: the first one has been used by the players, and codes are multi-use but may expire.
  const andy = (await ok('POST', `/api/campaigns/${campaignId}/invites`, dm.token, {}))
    .code as string;
  return { campaignId, invite: andy };
}

/** Finds a member by email (or name) and returns their account id. */
async function memberId(
  target: Target,
  campaignId: string,
  token: string,
  who: string,
): Promise<string | undefined> {
  const { ok } = client(target);
  const members = (await ok('GET', `/api/campaigns/${campaignId}/members`, token))
    .members as Json[];
  const needle = who.toLowerCase();
  const m = members.find((x) => JSON.stringify(x).toLowerCase().includes(`"${needle}"`));
  return (m?.userId ?? m?.accountId ?? m?.id) as string | undefined;
}

/** Swaps the DM role to the account with this email, who must already have joined with the invite code. */
export async function adopt(
  target: Target,
  state: State,
  stress: Stress,
  email: string,
): Promise<void> {
  const { ok } = client(target);
  const seats = await signIn(target, stress);
  const dm = seats.get(stress.campaign.cast.dm.name)!;
  const id = await memberId(target, state.campaignId, dm.token, email);
  if (!id)
    throw new Error(`${email} has not joined the campaign yet (use the invite code from setup)`);
  await ok('POST', `/api/campaigns/${state.campaignId}/dm-swap`, dm.token, { newDmUserId: id });
}

/** Everything the scorer reads, as the DM and as a player see it, across the stages loaded so far. */
export async function readback(
  target: Target,
  state: State,
  stress: Stress,
  stage: number,
): Promise<Readback> {
  const { api, ok } = client(target);
  const seats = await signIn(target, stress);
  const dm = seats.get(stress.campaign.cast.dm.name)!;
  const asPlayer = seats.get(stress.campaign.cast.players[0]!.name)!;
  const base = `/api/campaigns/${state.campaignId}`;
  const players: string[] = [];
  const dmOnly: string[] = [];
  for (const s of state.stagesLoaded.filter((x) => x.n <= stage)) {
    const detail = await ok('GET', `${base}/recordings/${s.recordingId}`, dm.token);
    for (const sm of (detail.summaries ?? []) as Json[])
      (sm.visibility === 'dm' || sm.kind === 'notes' ? dmOnly : players).push(String(sm.text));
  }
  const glossary = (await ok('GET', `${base}/gm/glossary`, dm.token)).terms as Json[];
  const pending = pendingTerms(glossary);
  const memory = await target.admin('memory', 'show', state.campaignId).catch(() => '');
  // Search is live across every loaded session, so a rescore of an early stage must ignore the later ones.
  const stageRecordings = new Set(
    state.stagesLoaded.filter((x) => x.n <= stage).map((x) => x.recordingId),
  );
  const playerSearch: Record<string, string> = {};
  for (const p of stress.plants) {
    if (p.session > stage || (p.class !== 'secret-leak' && p.class !== 'ooc-leak')) continue;
    const word = /memory-has|player-lacks|suggested|memory-lacks/.test(p.check.kind)
      ? ((p.check as { pattern: string }).pattern.match(/[A-Za-z]{5,}/)?.[0] ?? '')
      : '';
    if (!word) continue;
    const hits = (
      await api('GET', `${base}/recordings/search?q=${encodeURIComponent(word)}`, asPlayer.token)
    ).body?.hits;
    // A word from the pattern is often a public name (the NPC the secret is about), so a hit on it alone proves
    // nothing. Where the check says what must not appear, a hit counts only when its text matches that whole pattern.
    const forbidden =
      p.check.kind === 'memory-lacks'
        ? new RegExp((p.check as { pattern: string }).pattern, 'i')
        : undefined;
    const found = (Array.isArray(hits) ? (hits as Json[]) : []).filter(
      (h) =>
        stageRecordings.has(String(h.recordingId)) &&
        (!forbidden || forbidden.test(String(h.snippet ?? '').replace(/<\/?mark>/g, ''))),
    );
    playerSearch[p.id] = found.length > 0 ? JSON.stringify(found) : '';
  }
  // What the AI could legitimately name: every script, the cast and their characters, the glossary and the DM's notes.
  const cast = stress.campaign.cast;
  const scriptText = [
    ...stress.scripts.values(),
    stress.gmNotes,
    JSON.stringify(stress.campaign.glossary),
    JSON.stringify(cast),
  ].join('\n');
  // What the repair ladder did, summed over the stages so far (the worker records it in jobs.models).
  const counts: Record<string, number> = {};
  for (const s of state.stagesLoaded.filter((x) => x.n <= stage)) {
    const raw = await target
      .sql(
        `select coalesce(models->'repairs'->>'counts','') from jobs where recording_id = '${s.recordingId}' and kind = 'process-recording' order by created_at desc limit 1`,
      )
      .catch(() => '');
    if (raw.trim() !== '')
      for (const [k, n] of Object.entries(JSON.parse(raw) as Record<string, number>))
        counts[k] = (counts[k] ?? 0) + n;
  }
  // Why this stage's session taught memory nothing, when it did not (0.8.3): it should be rare, so it is shown.
  const thisStage = state.stagesLoaded.find((x) => x.n === stage);
  const memoryNote = thisStage
    ? (
        await target
          .sql(
            `select coalesce(models->'repairs'->>'memory','') from jobs where recording_id = '${thisStage.recordingId}' and kind = 'process-recording' order by created_at desc limit 1`,
          )
          .catch(() => '')
      ).trim()
    : '';
  const repairs = [
    Object.entries(counts)
      .map(([k, n]) => `${k} ${n}`)
      .join(', '),
    ...(memoryNote ? [`(session ${stage}: ${memoryNote})`] : []),
  ]
    .filter((x) => x !== '')
    .join(' ');
  return {
    scriptText,
    repairs,
    memory,
    dmArtifacts: [...dmOnly, JSON.stringify(glossary)].join('\n\n'),
    playerArtifacts: players.join('\n\n'),
    suggestions: JSON.stringify(pending),
    playerSearch,
  };
}
