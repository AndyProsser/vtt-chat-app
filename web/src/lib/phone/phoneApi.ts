import {
  batchBody,
  type CharacterRecord,
  type ItemType,
  type LootDraft,
  type Rarity,
  type SrdItem,
} from '@vtt-chat-app/shared';

import { ApiError, request } from '../api.js';
import type {
  CampaignItem,
  GmNoteFileItem,
  GmNotesData,
  LootItem,
  HandoutItem,
  RecordingItem,
  RsvpStatus,
  SearchHit,
  SessionItem,
  SummaryItem,
} from '../../types/phone.js';
import { lineFromHistory } from './chat.js';
import type { DmRequest, OpenTable } from './joinRequests.js';

interface Login {
  signedIn?: boolean;
  needsConsent?: boolean;
  user?: { id?: string; displayName?: string };
}

export interface Providers {
  consentVersion: string;
  /** The server can send mail, so the weekly digest can be offered. */
  mail?: boolean;
}

export const providers = () => request<Providers>('GET', '/api/auth/providers');

/** Signs in with email and password. The result says whether a changed recording notice must be accepted. */
export const login = (email: string, password: string) =>
  request<Login>('POST', '/api/auth/login', {
    body: { email, password, deviceLabel: 'Phone (browser)' },
  });

/** Signs in with a one-time code the DM or operator handed over. */
export const redeemCode = (code: string) =>
  request<Login>('POST', '/api/auth/magic-link/redeem', {
    body: { token: code.trim(), deviceLabel: 'Phone (browser)' },
  });

export const acceptConsent = (version: string) =>
  request('POST', '/api/auth/consent', { body: { version } });

/** Marks a table's chat read for this account (the unread counts on the other tables are measured from it). */
export const markChatRead = (campaignId: string) =>
  request<unknown>('POST', `/api/campaigns/${encodeURIComponent(campaignId)}/chat/read`);

/** The weekly digest: whether this account has it on. `enabled` sets it first. */
export const digestSetting = (enabled?: boolean) =>
  enabled === undefined
    ? request<{ user: { emailDigest?: boolean } }>('GET', '/api/auth/me')
    : request<{ user: { emailDigest?: boolean } }>('PATCH', '/api/auth/me', {
        body: { emailDigest: enabled },
      });

/** Is the browser's session cookie still good? Also slides its expiry, so opening the app keeps you signed in. */
export const me = () =>
  request<{ user: { id: string; displayName: string } }>('GET', '/api/auth/me');

export async function campaigns(): Promise<CampaignItem[]> {
  const res = await request<{
    campaigns: {
      campaign: {
        id: string;
        name: string;
        allowJoin?: boolean;
        description?: string;
        bard?: string;
      };
      role: 'dm' | 'player';
      dmName?: string | null;
      dmUserId?: string | null;
      dmAvatarUrl?: string | null;
      playerCount?: number | null;
      unreadChat?: number;
      unreadWhispers?: number;
    }[];
  }>('GET', '/api/campaigns');
  return res.campaigns.map((c) => ({
    id: c.campaign.id,
    name: c.campaign.name,
    role: c.role,
    ...(c.campaign.allowJoin === undefined ? {} : { allowJoin: c.campaign.allowJoin }),
    ...(c.campaign.description === undefined ? {} : { description: c.campaign.description }),
    ...(c.campaign.bard === undefined ? {} : { bard: c.campaign.bard }),
    ...(c.dmName ? { dmName: c.dmName } : {}),
    ...(c.dmUserId ? { dmUserId: c.dmUserId } : {}),
    ...(c.dmAvatarUrl ? { dmAvatarUrl: c.dmAvatarUrl } : {}),
    ...(typeof c.playerCount === 'number' ? { playerCount: c.playerCount } : {}),
    unreadChat: typeof c.unreadChat === 'number' ? c.unreadChat : 0,
    unreadWhispers: typeof c.unreadWhispers === 'number' ? c.unreadWhispers : 0,
  }));
}

/** Whether this account may make a new table. An older server does not say, which reads as yes. */
export const canCreateTable = (): Promise<boolean> =>
  request<{ canCreateCampaign?: boolean }>('GET', '/api/campaigns').then(
    (r) => r.canCreateCampaign !== false,
  );

/** Tables that take requests to join (empty when the operator's directory is off). */
export const openTables = () =>
  request<{ campaigns: OpenTable[] }>('GET', '/api/campaigns/open').then((r) => r.campaigns);

/** Starts a table; the caller becomes its DM. */
export const createCampaign = (name: string) =>
  request<{ campaign: { id: string } }>('POST', '/api/campaigns', {
    body: { name: name.trim() },
  }).then((r) => ({ id: r.campaign.id }));

/** Joins a table with an invite code (the same code the link and the QR carry). */
export const joinWithCode = (code: string) =>
  request<{ membership: { campaignId: string } }>('POST', '/api/campaigns/join', {
    body: { code: code.trim() },
  }).then((r) => ({ id: r.membership.campaignId }));

export const requestToJoin = (campaignId: string, message: string) =>
  request('POST', `/api/campaigns/${campaignId}/join-requests`, {
    body: message ? { message } : {},
  });

export const withdrawJoinRequest = (campaignId: string) =>
  request('DELETE', `/api/campaigns/${campaignId}/join-requests/mine`);

/** The DM's view: the switch and every request (pending and recent decisions). */
export const joinRequests = (campaignId: string) =>
  request<{ allowJoin: boolean; requests: DmRequest[] }>(
    'GET',
    `/api/campaigns/${campaignId}/join-requests`,
  );

export const decideJoinRequest = (campaignId: string, requestId: string, approve: boolean) =>
  request('POST', `/api/campaigns/${campaignId}/join-requests/${requestId}/decision`, {
    body: { approve },
  });

/** The DM edits the name and description, and picks the storyteller; send only what changed. */
export const updateCampaign = (
  campaignId: string,
  body: { name?: string; description?: string; bard?: string },
) => request('PATCH', `/api/campaigns/${campaignId}`, { body });

/** Which storytellers this server offers, and who will tell this campaign's tales. */
export const storytellers = (campaignId: string) =>
  request<{ offered: string[]; chosen: string; effective: string }>(
    'GET',
    `/api/campaigns/${campaignId}/storytellers`,
  );

/** One invite code for the whole group (the server's default expiry). */
export const createInvite = (campaignId: string) =>
  request<{ code: string; expiresAt?: number }>('POST', `/api/campaigns/${campaignId}/invites`, {
    body: {},
  });

/** Stops every invite link still in use. */
export const resetInvites = (campaignId: string) =>
  request('DELETE', `/api/campaigns/${campaignId}/invites`);

export const leaveCampaign = (campaignId: string) =>
  request('POST', `/api/campaigns/${campaignId}/leave`, { body: {} });

export const setAllowJoin = (campaignId: string, allowJoin: boolean) =>
  request('PATCH', `/api/campaigns/${campaignId}`, { body: { allowJoin } });

export async function chatHistory(campaignId: string, before?: number) {
  const query = before === undefined ? '?limit=50' : `?limit=50&before=${before}`;
  const res = await request<{ messages: Parameters<typeof lineFromHistory>[0][] }>(
    'GET',
    `/api/campaigns/${campaignId}/chat${query}`,
  );
  return res.messages.map(lineFromHistory);
}

export async function sessions(campaignId: string): Promise<SessionItem[]> {
  const res = await request<{ sessions: SessionItem[] }>(
    'GET',
    `/api/campaigns/${campaignId}/sessions`,
  );
  return res.sessions;
}

export const answerRsvp = (campaignId: string, sessionId: string, status: RsvpStatus) =>
  request('PUT', `/api/campaigns/${campaignId}/sessions/${sessionId}/rsvp`, {
    body: { status },
  });

export async function handouts(campaignId: string): Promise<HandoutItem[]> {
  const res = await request<{ handouts: HandoutItem[] }>(
    'GET',
    `/api/campaigns/${campaignId}/handouts`,
  );
  return res.handouts;
}

// ---- the party's loot ----

/** The DM's loot list also holds what is prepared and not yet dropped; that is the shelf, not the table. */
async function lootList(campaignId: string): Promise<LootItem[]> {
  const res = await request<{ loot: LootItem[] }>('GET', `/api/campaigns/${campaignId}/loot`);
  return res.loot;
}

/** What is on the table: dropped loot. */
export async function lootItems(campaignId: string): Promise<LootItem[]> {
  return (await lootList(campaignId)).filter((i) => i.droppedAt !== null);
}

/** The DM's shelf: loot prepared ahead and not yet dropped (players never get it from the server). */
export async function lootShelf(campaignId: string): Promise<LootItem[]> {
  return (await lootList(campaignId)).filter((i) => i.droppedAt === null);
}

/** Drops a prepared item; a custom item's name and text may be reworded as it goes. */
export const dropPrepared = (
  campaignId: string,
  itemId: string,
  edits: { name?: string; description?: string } = {},
) => request('POST', `/api/campaigns/${campaignId}/loot/${itemId}/drop`, { body: edits });

/** Takes an item off the shelf without dropping it. */
export const removeLoot = (campaignId: string, itemId: string) =>
  request('DELETE', `/api/campaigns/${campaignId}/loot/${itemId}`);

/** One action on one item: the path and body come from `lootRequest` (shared with the desktop app). */
export const lootDo = (
  campaignId: string,
  itemId: string,
  req: { path: string; body: Record<string, unknown> },
) => request('POST', `/api/campaigns/${campaignId}/loot/${itemId}/${req.path}`, { body: req.body });

// ---- the DM's loot bench: stage a random roll, an SRD search result or a custom item, then drop them all ----

export const lootRoll = (campaignId: string, cr: number, kind: 'individual' | 'hoard') =>
  request<{ drafts: LootDraft[] }>('POST', `/api/campaigns/${campaignId}/loot/roll`, {
    body: { cr, kind },
  });

export const lootReroll = (campaignId: string, cr: number, draft: LootDraft) =>
  request<{ draft: LootDraft }>('POST', `/api/campaigns/${campaignId}/loot/roll/reroll`, {
    body: { cr, draft },
  });

export const lootCatalog = (
  campaignId: string,
  query: { q?: string; type?: ItemType; rarity?: Rarity; limit?: number },
) =>
  request<{ items: SrdItem[] }>('POST', `/api/campaigns/${campaignId}/loot/catalog`, {
    body: query,
  });

export const lootBatch = (campaignId: string, drafts: LootDraft[]) =>
  request('POST', `/api/campaigns/${campaignId}/loot/batch`, { body: batchBody(drafts) });

/** Ticks (or un-ticks) "I have added this to my game sheet" for an item you hold, the party stash or your share. */
export const lootConfirm = (campaignId: string, itemId: string, confirmed: boolean) =>
  request('POST', `/api/campaigns/${campaignId}/loot/${itemId}/confirm`, { body: { confirmed } });

// ---- the DM's tools (the server refuses anyone else with 403) ----

/** A new note: a DM-only draft until it is shown. */
export const createNote = (campaignId: string, title: string, text: string) =>
  request<{ handout: HandoutItem }>('POST', `/api/campaigns/${campaignId}/handouts`, {
    body: { title, text },
  }).then((r) => r.handout);

export const updateNote = (
  campaignId: string,
  id: string,
  patch: { title?: string; text?: string },
) =>
  request<{ handout: HandoutItem }>('PATCH', `/api/campaigns/${campaignId}/handouts/${id}`, {
    body: patch,
  }).then((r) => r.handout);

export const showHandout = (campaignId: string, id: string) =>
  request('POST', `/api/campaigns/${campaignId}/handouts/${id}/show`, { body: { to: 'all' } });

// ---- the DM's welcome (protocol 7) ----

export interface WelcomeState {
  note: string;
  handout: { id: string; title: string; body: string | null } | null;
  /** Current players who have been welcomed. */
  sentTo: number;
  players: number;
}

export const welcome = (campaignId: string) =>
  request<WelcomeState>('GET', `/api/campaigns/${campaignId}/welcome`);

/** Saves the note; the first save sends it to every player already at the table. */
export const saveWelcomeNote = (campaignId: string, note: string) =>
  request<WelcomeState>('PUT', `/api/campaigns/${campaignId}/welcome`, { body: { note } });

export const sendWelcomeAgain = (campaignId: string) =>
  request<{ sentTo: number }>('POST', `/api/campaigns/${campaignId}/welcome/send`, { body: {} });

export const makeWelcomeHandout = (campaignId: string, title: string, text: string) =>
  request('POST', `/api/campaigns/${campaignId}/welcome/handout`, { body: { title, text } });

/** Whether a handout is still there for this person: a 404 means gone, anything else counts as there. */
export async function handoutExists(campaignId: string, id: string): Promise<boolean> {
  try {
    await request('GET', `/api/campaigns/${campaignId}/handouts/${id}`);
    return true;
  } catch (e) {
    return !(e instanceof ApiError && e.status === 404);
  }
}

/** A player's own read mark on a handout (the DM keeps none). */
export const markHandout = (campaignId: string, id: string, read: boolean) =>
  request('POST', `/api/campaigns/${campaignId}/handouts/${id}/${read ? 'read' : 'unread'}`);

export const hideHandout = (campaignId: string, id: string) =>
  request('POST', `/api/campaigns/${campaignId}/handouts/${id}/hide`, { body: {} });

export const deleteHandout = (campaignId: string, id: string) =>
  request('DELETE', `/api/campaigns/${campaignId}/handouts/${id}`);

export const createSession = (
  campaignId: string,
  body: { title: string; startsAt: number; durationMinutes: number; notes: string },
) => request('POST', `/api/campaigns/${campaignId}/sessions`, { body });

export const updateSession = (
  campaignId: string,
  id: string,
  patch: { title?: string; startsAt?: number; durationMinutes?: number; notes?: string },
) => request('PATCH', `/api/campaigns/${campaignId}/sessions/${id}`, { body: patch });

export const cancelSession = (campaignId: string, id: string) =>
  request('DELETE', `/api/campaigns/${campaignId}/sessions/${id}`);

export async function recordings(campaignId: string): Promise<RecordingItem[]> {
  const res = await request<{ recordings: RecordingItem[] }>(
    'GET',
    `/api/campaigns/${campaignId}/recordings`,
  );
  return res.recordings;
}

/** Marks a session read or unread for this person only (safe to repeat). */
export const markSession = (campaignId: string, id: string, read: boolean) =>
  request('POST', `/api/campaigns/${campaignId}/recordings/${id}/${read ? 'read' : 'unread'}`);

export async function recording(campaignId: string, id: string) {
  return request<{ summaries: SummaryItem[] }>(
    'GET',
    `/api/campaigns/${campaignId}/recordings/${id}`,
  );
}

/** A handout's file, as a Blob. Fetched (with the session cookie) so a failure can be told from a missing picture, then shown from a blob URL. */
export async function handoutFile(
  campaignId: string,
  handoutId: string,
  index: number,
): Promise<Blob> {
  const response = await fetch(
    `/api/campaigns/${campaignId}/handouts/${handoutId}/files/${index}`,
    { credentials: 'same-origin' },
  );
  if (!response.ok) throw new Error(`file ${response.status}`);
  return response.blob();
}

/**
 * A handout picture made small (0.9.4), for showing in a list or inline: a few tens of KB instead of a whole map.
 * A server without previews (404), a picture it could not shrink, or a failed request gets the original instead,
 * so the picture still shows.
 */
export async function handoutPreview(
  campaignId: string,
  handoutId: string,
  index: number,
): Promise<Blob> {
  try {
    const response = await fetch(
      `/api/campaigns/${campaignId}/handouts/${handoutId}/files/${index}/preview`,
      { credentials: 'same-origin' },
    );
    if (response.ok) return await response.blob();
  } catch {
    // fall through to the original
  }
  return handoutFile(campaignId, handoutId, index);
}

/**
 * Searches the campaign's tales and summaries. The server also gives a DM the lines of the transcript; the
 * phone has no transcript view (that is the desktop app's, in dev mode), so they are left out here.
 */
export async function searchHistory(campaignId: string, q: string): Promise<SearchHit[]> {
  const res = await request<{ hits: SearchHit[] }>(
    'GET',
    `/api/campaigns/${campaignId}/recordings/search?q=${encodeURIComponent(q)}`,
  );
  return res.hits.filter((h) => h.source === 'summary');
}

// ---- Characters and the D&D Beyond link (existing routes; the desktop app uses the same ones) ----

export const myCharacters = (campaignId: string) =>
  request<{ characters: CharacterRecord[] }>('GET', `/api/campaigns/${campaignId}/characters`);

export const saveCharacter = (
  campaignId: string,
  characterId: string,
  patch: Record<string, unknown>,
) =>
  request<{ character: CharacterRecord }>(
    'PATCH',
    `/api/campaigns/${campaignId}/characters/${characterId}`,
    { body: patch },
  );

export const addCharacter = (campaignId: string, body: Record<string, unknown>) =>
  request<{ character: CharacterRecord }>('POST', `/api/campaigns/${campaignId}/characters`, {
    body,
  });

/** Deletes one of your own characters (the server hands the part to your next one if it was the one played). */
export const deleteCharacter = (campaignId: string, characterId: string) =>
  request('DELETE', `/api/campaigns/${campaignId}/characters/${characterId}`);

/** Makes this the character the table sees you playing. */
export const playCharacter = (campaignId: string, characterId: string) =>
  request('PUT', `/api/campaigns/${campaignId}/active-character`, { body: { characterId } });

/** Whether the operator switched D&D Beyond sync on. */
export const ddbEnabled = () => request<{ enabled: boolean }>('GET', '/api/ddb/status');

export const ddbCall = (
  action: 'link' | 'sync' | 'unlink',
  campaignId: string,
  characterId: string,
  url?: string,
) =>
  request<{ character: CharacterRecord }>('POST', `/api/ddb/${action}`, {
    body: { campaignId, characterId, ...(url ? { url } : {}) },
  });

// ---- The DM's notes (the DM's alone; the same endpoints as the desktop app) -------------------

/** The notes page, its attachments, and the largest file this server takes. */
export const gmNotes = (campaignId: string) =>
  request<GmNotesData>('GET', `/api/campaigns/${campaignId}/gm/notes`);

export const saveGmNotes = (campaignId: string, body: string) =>
  request('PUT', `/api/campaigns/${campaignId}/gm/notes`, { body: { body } });

/** Saves the notes over the version the edit started from; `changed` when someone else's save got there first. */
export async function saveGmNotesFrom(
  campaignId: string,
  body: string,
  base: number | null,
): Promise<'saved' | 'changed'> {
  try {
    await request('POST', `/api/campaigns/${campaignId}/gm/notes/save`, { body: { body, base } });
    return 'saved';
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) return 'changed';
    throw e;
  }
}

/** An attachment, as a Blob: fetched with the session cookie so a failure can be told from a picture that is just slow. */
export async function gmNoteFile(campaignId: string, fileId: string): Promise<Blob> {
  const response = await fetch(`/api/campaigns/${campaignId}/gm/notes/files/${fileId}`, {
    credentials: 'same-origin',
  });
  if (!response.ok) throw new Error(`file ${response.status}`);
  return response.blob();
}

/** POSTs a file's own bytes (the server decides the type from the bytes) and returns the reply's JSON. */
async function postFile(url: string, file: File): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-VTT-Client': 'web', 'Content-Type': 'application/octet-stream' },
    body: file,
  });
  const text = await response.text();
  const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!response.ok) {
    throw new ApiError(
      String(data.error ?? 'error'),
      String(data.message ?? `upload failed (${response.status})`),
      response.status,
    );
  }
  return data;
}

/** Attaches a picture or PDF: the file's own bytes in the body, its name in the query. */
export async function addGmNoteFile(campaignId: string, file: File): Promise<GmNoteFileItem> {
  const data = await postFile(
    `/api/campaigns/${campaignId}/gm/notes/files?name=${encodeURIComponent(file.name)}`,
    file,
  );
  return data.file as GmNoteFileItem;
}

/** Makes a picture or map handout from one picture (the DM's alone; more pictures are added on the desktop). */
export async function uploadHandout(
  campaignId: string,
  { title, kind, file }: { title: string; kind: 'image' | 'map'; file: File },
): Promise<HandoutItem> {
  const query = `title=${encodeURIComponent(title)}&kind=${kind}&name=${encodeURIComponent(file.name)}`;
  const data = await postFile(`/api/campaigns/${campaignId}/handouts/upload?${query}`, file);
  return data.handout as HandoutItem;
}

export const deleteGmNoteFile = (campaignId: string, fileId: string) =>
  request('DELETE', `/api/campaigns/${campaignId}/gm/notes/files/${fileId}`);
