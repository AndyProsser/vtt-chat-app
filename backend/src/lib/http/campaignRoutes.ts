import { Router } from 'express';
import { z } from 'zod';

import type { AccountService } from '../auth/accountService.js';
import type { CampaignService } from '../campaigns/campaignService.js';
import { DomainError } from '../errors.js';
import type { Character, User } from '../../types/index.js';
import type { RecordingChange, RecordingState } from '../recording/recordingState.js';
import { mintLiveKitToken } from '../session/liveKitToken.js';
import type { Store } from '../store/store.js';
import { authOf, requireAuth } from './middleware.js';
import type { RateLimiter } from './rateLimit.js';
import { npcMessageFor } from '../chat/npcView.js';

const createBody = z.object({ name: z.string().max(200) });
const inviteBody = z.object({ expiresInDays: z.number().positive().max(365).optional() });
const joinBody = z.object({ code: z.string().max(64) });
const characterBody = z.object({
  name: z.string().max(200),
  className: z.string().max(80).nullable().default(null),
  race: z.string().max(80).nullable().default(null),
  level: z.number().int().min(1).max(30).nullable().default(null),
  avatarUrl: z.string().url().max(2048).nullable().default(null),
});
/** Create from a D&D Beyond link in one step: nothing else is needed, the sheet fills the rest in. */
/** The most an unread count shows; past it the number is just "lots". */
const MAX_UNREAD_COUNT = 999;

const characterFromLinkBody = z.object({ sourceUrl: z.string().max(2048) });
const characterPatch = z.object({
  name: z.string().max(200).optional(),
  className: z.string().max(80).nullable().optional(),
  race: z.string().max(80).nullable().optional(),
  level: z.number().nullable().optional(),
  avatarUrl: z.string().max(2048).nullable().optional(),
});
const activeBody = z.object({ characterId: z.string().max(64) });
const swapBody = z.object({ newDmUserId: z.string().max(64) });
const chatQuery = z.object({
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
const recordingBody = z.object({ action: z.enum(['start', 'pause', 'resume', 'stop']) });

export interface CampaignRouteDeps {
  accounts: AccountService;
  campaigns: CampaignService;
  store: Store;
  liveKit: { url: string; apiKey: string; apiSecret: string };
  /** Slows guessing of invite codes. Keyed by client address. */
  inviteLimiter: RateLimiter;
  /** Called when roles, members or characters change, so live clients can refresh. */
  onRosterChanged?: (campaignId: string) => void;
  /** A person has joined through an invite and the membership is committed: the welcome whisper goes out (protocol 7). */
  onJoined?: (campaignId: string, userId: string) => Promise<void>;
  /** Whether each campaign is recording. */
  recording: RecordingState;
  /** Called after a recording change, so every client can play its local cue. */
  onRecordingChanged?: (change: RecordingChange) => void;
  /** Saves a recording change to the database before it is announced (2026-12-12). */
  persistRecording?: (change: RecordingChange) => Promise<void>;
  /** Awaited just before a recording change is made, so what the apps are told about where it is processed is current. */
  beforeRecordingChange?: () => Promise<void>;
  /** Makes a character from a D&D Beyond link in one step (the sync, when the operator has it on). */
  createLinkedCharacter?: (user: User, campaignId: string, url: string) => Promise<Character>;
  /** How long the campaign's DM has had no connection (0 while connected). */
  dmAwayMs?: (campaignId: string) => Promise<number>;
  /** How long the DM may be away before players may pause, resume or stop a recording. */
  recordingGraceMs?: number;
  /** Handouts a player can see and has not read, for the campaign list (protocol 7). */
  unreadHandouts?: (campaignId: string, userId: string) => Promise<number>;
}

function param(value: string | string[] | undefined): string {
  if (typeof value !== 'string' || value.length === 0) throw new DomainError('invalid_input');
  return value;
}

export function campaignRoutes(deps: CampaignRouteDeps): Router {
  const {
    campaigns,
    store,
    liveKit,
    inviteLimiter,
    onRosterChanged,
    onJoined,
    recording,
    onRecordingChanged,
    dmAwayMs,
    recordingGraceMs = 30_000,
  } = deps;
  const router = Router();
  router.use(requireAuth(deps.accounts));

  router.get('/', async (_req, res) => {
    const memberships = await store.listMembershipsForUser(authOf(res).user.id);
    const items = [];
    for (const membership of memberships) {
      const campaign = await store.getCampaign(membership.campaignId);
      if (!campaign) continue;
      const seats = await store.listMemberships(campaign.id);
      const dm = seats.find((m) => m.role === 'dm');
      const dmUser = dm ? await store.getUser(dm.userId) : undefined;
      // New chat since this person last read it (capped for display). The first time a table is listed there is no
      // marker yet, so one is set now and counting starts from here rather than from the whole history.
      const userId = authOf(res).user.id;
      let since = await store.getChatReadAt(userId, campaign.id);
      if (since === undefined) {
        since = Date.now();
        await store.setChatReadAt(userId, campaign.id, since);
      }
      const unread = await store.countUnreadChat(campaign.id, userId, since);
      items.push({
        campaign,
        role: membership.role,
        dmName: dmUser?.displayName ?? null,
        // For the table switcher: who the DM is (so a session's answers can leave them out), their picture, and
        // how many players sit at the table. Older apps ignore all three.
        dmUserId: dm?.userId ?? null,
        dmAvatarUrl: dmUser?.avatarUrl ?? null,
        playerCount: seats.filter((m) => m.role === 'player').length,
        unreadChat: Math.min(unread.chat, MAX_UNREAD_COUNT),
        unreadWhispers: Math.min(unread.whispers, MAX_UNREAD_COUNT),
        // Players only: the DM keeps no read state on handouts.
        ...(membership.role === 'player' && deps.unreadHandouts
          ? {
              unreadHandouts: Math.min(
                await deps.unreadHandouts(campaign.id, userId),
                MAX_UNREAD_COUNT,
              ),
            }
          : {}),
      });
    }
    // Whether this account may make a new table, so the apps can disable the button instead of failing after submit.
    const settings = await store.getSettings();
    const canCreateCampaign = settings.campaignCreation === 'open' || authOf(res).user.isAdmin;
    res.json({ campaigns: items, canCreateCampaign });
  });

  router.post('/', async (req, res) => {
    const body = createBody.parse(req.body);
    const campaign = await campaigns.createCampaign(authOf(res).user, body.name);
    res.status(201).json({ campaign });
  });

  // Joining is by invite code (emailed link, side channel or QR all carry the same code).
  router.post('/join', async (req, res) => {
    const body = joinBody.parse(req.body);
    if (!inviteLimiter.allow(`invite:${req.ip}`)) {
      res
        .status(429)
        .json({ error: 'rate_limited', message: 'too many attempts; try again later' });
      return;
    }
    const membership = await campaigns.joinWithInvite(authOf(res).user, body.code);
    onRosterChanged?.(membership.campaignId);
    await onJoined?.(membership.campaignId, membership.userId);
    res.status(201).json({ membership });
  });

  router.get('/:id/members', async (req, res) => {
    const members = await campaigns.listMembers(authOf(res).user, param(req.params.id));
    res.json({ members });
  });

  // Which storytellers this server offers, and who will tell this campaign's tales (the picker shows only these).
  router.get('/:id/storytellers', async (req, res) => {
    res.json(await campaigns.storytellers(authOf(res).user, param(req.params.id)));
  });

  router.post('/:id/invites', async (req, res) => {
    const body = inviteBody.parse(req.body ?? {});
    const options = body.expiresInDays === undefined ? {} : { expiresInDays: body.expiresInDays };
    const { invite, code } = await campaigns.createInvite(
      authOf(res).user,
      param(req.params.id),
      options,
    );
    // The only time the code is ever shown; only its hash is stored.
    res.status(201).json({ code, expiresAt: invite.expiresAt });
  });

  // "Reset invite links": every link still in use stops working. People already in stay in.
  router.delete('/:id/invites', async (req, res) => {
    const revoked = await campaigns.revokeAllInvites(authOf(res).user, param(req.params.id));
    res.json({ revoked });
  });

  router.delete('/:id/invites/:code', async (req, res) => {
    await campaigns.revokeInvite(authOf(res).user, param(req.params.id), param(req.params.code));
    res.status(204).end();
  });

  router.get('/:id/characters', async (req, res) => {
    const characters = await campaigns.listMyCharacters(authOf(res).user, param(req.params.id));
    res.json({ characters });
  });

  router.patch('/:id/characters/:characterId', async (req, res) => {
    const campaignId = param(req.params.id);
    const patch = characterPatch.parse(req.body);
    const character = await campaigns.updateCharacter(
      authOf(res).user,
      campaignId,
      param(req.params.characterId),
      {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.className !== undefined ? { className: patch.className } : {}),
        ...(patch.race !== undefined ? { race: patch.race } : {}),
        ...(patch.level !== undefined ? { level: patch.level } : {}),
        ...(patch.avatarUrl !== undefined ? { avatarUrl: patch.avatarUrl } : {}),
      },
    );
    onRosterChanged?.(campaignId);
    res.json({ character });
  });

  router.post('/:id/characters', async (req, res) => {
    const campaignId = param(req.params.id);
    if (req.body && typeof req.body === 'object' && 'sourceUrl' in req.body) {
      const { sourceUrl } = characterFromLinkBody.parse(req.body);
      if (!deps.createLinkedCharacter)
        throw new DomainError('not_found', 'D&D Beyond sync is not enabled on this server');
      const linked = await deps.createLinkedCharacter(authOf(res).user, campaignId, sourceUrl);
      onRosterChanged?.(campaignId);
      res.status(201).json({ character: linked });
      return;
    }
    const body = characterBody.parse(req.body);
    const character = await campaigns.addCharacter(authOf(res).user, campaignId, body);
    onRosterChanged?.(campaignId);
    res.status(201).json({ character });
  });

  router.delete('/:id/characters/:characterId', async (req, res) => {
    const campaignId = param(req.params.id);
    await campaigns.deleteCharacter(authOf(res).user, campaignId, param(req.params.characterId));
    onRosterChanged?.(campaignId);
    res.status(204).end();
  });

  router.put('/:id/active-character', async (req, res) => {
    const body = activeBody.parse(req.body);
    const campaignId = param(req.params.id);
    const membership = await campaigns.setActiveCharacter(
      authOf(res).user,
      campaignId,
      body.characterId,
    );
    // The table sees who you play, so everyone's roster (and your own other screens) must follow.
    onRosterChanged?.(campaignId);
    res.json({ membership });
  });

  // The DM and a player swap places in one request.
  router.post('/:id/dm-swap', async (req, res) => {
    const body = swapBody.parse(req.body);
    const campaignId = param(req.params.id);
    if (recording.current(campaignId))
      throw new DomainError('conflict', 'stop the recording before handing over the DM role');
    await campaigns.swapDm(authOf(res).user, campaignId, body.newDmUserId);
    onRosterChanged?.(campaignId);
    res.status(204).end();
  });

  router.post('/:id/leave', async (req, res) => {
    const campaignId = param(req.params.id);
    await campaigns.leaveCampaign(authOf(res).user, campaignId);
    onRosterChanged?.(campaignId);
    res.status(204).end();
  });

  // Start / pause / resume / stop recording: the DM only. The server owns the state; clients are
  // told and each plays its own local cue (never through the SFU, so it is not in the recording).
  // Chat history, newest page first-to-last. The store filters by viewer, so a player gets the
  // table's chat plus only the whispers they sent or received.
  // Marks this table's chat read for the caller (the app calls it while the chat is on screen).
  router.post('/:id/chat/read', async (req, res) => {
    const { user } = authOf(res);
    const campaignId = param(req.params.id);
    if (!(await store.getMembership(campaignId, user.id))) {
      throw new DomainError('forbidden', 'not a member of this campaign');
    }
    await store.setChatReadAt(user.id, campaignId, Date.now());
    res.status(204).end();
  });

  router.get('/:id/chat', async (req, res) => {
    const { user } = authOf(res);
    const campaignId = param(req.params.id);
    const membership = await store.getMembership(campaignId, user.id);
    if (!membership) {
      throw new DomainError('forbidden', 'not a member of this campaign');
    }
    const query = chatQuery.safeParse(req.query);
    if (!query.success) throw new DomainError('invalid_input', 'bad paging parameters');
    const messages = await store.listChat(campaignId, user.id, {
      limit: query.data.limit,
      ...(query.data.before !== undefined ? { before: query.data.before } : {}),
    });
    // A character's line (`/npc`) is shown to a player without the DM's account.
    res.json({ messages: messages.map((m) => npcMessageFor(m, membership.role === 'dm')) });
  });

  router.post('/:id/recording', async (req, res) => {
    const body = recordingBody.parse(req.body);
    const { user } = authOf(res);
    const campaignId = param(req.params.id);
    const membership = await store.getMembership(campaignId, user.id);
    if (!membership) throw new DomainError('forbidden', 'not a member of this campaign');
    if (membership.role !== 'dm') {
      // Players may pause, resume or stop (never start) once the DM has been away past the grace period.
      const away =
        body.action !== 'start' && recording.current(campaignId) ? await dmAwayMs?.(campaignId) : 0;
      if (away === undefined || away < recordingGraceMs)
        throw new DomainError(
          'forbidden',
          `only the DM can control recording (players can step in once the DM has been away ${Math.round(recordingGraceMs / 1000)} seconds)`,
        );
    }

    await deps.beforeRecordingChange?.();
    // The operator's cap on tables recording at once (`recording.max-tables`; 0 = no limit). Only a start is refused,
    // and the check is made where the slot is taken, so two DMs pressing start together cannot both pass it.
    const maxTables = body.action === 'start' ? (await store.getSettings()).maxRecordingTables : 0;
    // Saved before anyone is told; a failed save undoes the change and the DM is told to try again.
    const change = await recording.change(campaignId, body.action, deps.persistRecording, {
      maxTables,
    });
    onRecordingChanged?.(change);
    res.json({ recordingId: change.recordingId, event: change.event });
  });

  // Voice access follows membership: a LiveKit token is issued only to members, for that
  // campaign's room only. The name shown to others is the active character's, else the account's.
  router.post('/:id/voice-token', async (req, res) => {
    const { user } = authOf(res);
    const campaignId = param(req.params.id);
    const membership = await store.getMembership(campaignId, user.id);
    if (!membership) throw new DomainError('forbidden', 'not a member of this campaign');

    const character = membership.activeCharacterId
      ? await store.getCharacter(membership.activeCharacterId)
      : undefined;
    const token = await mintLiveKitToken({
      apiKey: liveKit.apiKey,
      apiSecret: liveKit.apiSecret,
      identity: user.id,
      roomName: campaignId,
      name: character?.name ?? user.displayName,
    });
    res.json({ url: liveKit.url, token, roomName: campaignId });
  });

  return router;
}
