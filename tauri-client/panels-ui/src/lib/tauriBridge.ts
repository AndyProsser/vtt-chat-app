import { invoke } from '@tauri-apps/api/core';
import type { NotifyPrefs } from './notifyPrefs.js';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  LiveKitConnectionState,
  MicrophoneStatePayload,
  SpeakingStatePayload,
} from '@vtt-chat-app/shared';

import { ACCOUNT_ERROR_EVENT, SYNC_EVENT } from '../consts/index.js';
import type { NoiseFilterLevel } from './noiseFilter.js';
import type { VoiceCatalog } from './voiceCatalog.js';
import type { VoiceTestStatus } from './voiceTest.js';
import type { Status } from './statusStore.js';
import type { TableNotices } from '../types/tableNotices.js';
import type { UpdateInfo } from './updateInfo.js';
import type {
  AccountError,
  AccountStatus,
  ConnectLink,
  DeviceStart,
  GmNoteFile,
  Hydration,
  JoinRequestRow,
  OpenCampaignCard,
  RecordingAction,
  RsvpStatus,
  SessionView,
  SyncEvent,
} from '../types/index.js';
import {
  LIVEKIT_MICROPHONE_EVENT,
  LIVEKIT_SPEAKERS_EVENT,
  LIVEKIT_STATE_EVENT,
} from '@vtt-chat-app/shared';

/**
 * Where voice and the microphone stand right now. The app joins voice when it starts, before any window
 * is listening, so a window asks once when it opens instead of waiting for a change that may never come.
 */
export const livekitSnapshot = () =>
  invoke<[LiveKitConnectionState, MicrophoneStatePayload]>('livekit_snapshot');

export function onLiveKitState(
  handler: (state: LiveKitConnectionState) => void,
): Promise<UnlistenFn> {
  return listen<LiveKitConnectionState>(LIVEKIT_STATE_EVENT, (event) => handler(event.payload));
}

/** Status (online, away, offline) and the choice of when to go Away by itself. Every launch starts Offline. */
export const statusGet = () => invoke<Status>('status_get');
export const statusVoiceProblem = () => invoke<string | null>('status_voice_problem');
export const statusVoiceProblemDismiss = () => invoke<void>('status_voice_problem_dismiss');
export const onVoiceProblem = (handler: (problem: string | null) => void): Promise<UnlistenFn> =>
  listen<string | null>('status:voice-problem', (event) => handler(event.payload));
/** The app's own connection to the server (not voice). */
export const syncConnected = () => invoke<boolean>('sync_connected');
export function onSyncConnection(handler: (connected: boolean) => void): Promise<UnlistenFn> {
  return listen<boolean>('sync:connection', (event) => handler(event.payload));
}
export const statusSet = (status: Status) => invoke<void>('status_set', { status });
export const awayMinutesGet = () => invoke<number>('away_minutes_get');
export const awayMinutesSet = (minutes: number) => invoke<void>('away_minutes_set', { minutes });
export const notifyPrefsGet = () => invoke<NotifyPrefs>('notify_prefs_get');
export const notifyPrefsSet = (prefs: NotifyPrefs) => invoke<void>('notify_prefs_set', { prefs });
export function onStatus(handler: (status: Status) => void): Promise<UnlistenFn> {
  return listen<Status>('status:changed', (event) => handler(event.payload));
}
/** The countdown and the two offers of "nobody left connected" (0.8.1). The rules run in Rust. */
export const tableNoticesGet = () => invoke<TableNotices>('table_notices_get');
export function onTableNotices(handler: (notices: TableNotices) => void): Promise<UnlistenFn> {
  return listen<TableNotices>('table:notices', (event) => handler(event.payload));
}
export const tableStay = () => invoke<void>('table_stay');
export const tableDismissResume = () => invoke<void>('table_dismiss_resume');
export const tableEndSession = () => invoke<void>('table_end_session');

/** An unmute was pressed (hotkey) while not in voice: offer to join. */
export function onOfferConnect(handler: () => void): Promise<UnlistenFn> {
  return listen('status:offer-connect', () => handler());
}

/** Opens (or focuses) the viewer window for one handout. Each handout gets its own window. */
export const handoutViewOpen = (id: string) => invoke<void>('handout_view_open', { id });
/** Opens (or focuses) a window for one recorded session's history, on the tab it is asked to open on. */
export const sessionViewOpen = (id: string, tab?: string) =>
  invoke<void>('session_view_open', { id, tab: tab ?? null });
/** Puts a session's name in this session window's title bar. */
export const sessionConfigureWindow = (title: string) =>
  invoke<void>('session_configure', { title });
/** Sets this handout window's title and, for a short text handout, shrinks it to fit. */
export const handoutConfigureWindow = (title: string, compact: boolean) =>
  invoke<void>('handout_configure', { title, compact });

export function onMicrophoneState(
  handler: (payload: MicrophoneStatePayload) => void,
): Promise<UnlistenFn> {
  return listen<MicrophoneStatePayload>(LIVEKIT_MICROPHONE_EVENT, (event) =>
    handler(event.payload),
  );
}

/** Emitted on every `RoomEvent::ActiveSpeakersChanged` — carries the complete current speaker set. */
export function onSpeakersChanged(
  handler: (payload: SpeakingStatePayload) => void,
): Promise<UnlistenFn> {
  return listen<SpeakingStatePayload>(LIVEKIT_SPEAKERS_EVENT, (event) => handler(event.payload));
}

export function connectLiveKit(url: string, token: string): Promise<void> {
  return invoke('livekit_connect', { url, token });
}

/** Joins voice with the signed-in account (`voice_connect`); chat does not need it. */
export function voiceConnect(): Promise<void> {
  return invoke('voice_connect');
}

export function disconnectLiveKit(): Promise<void> {
  return invoke('livekit_disconnect');
}

export function setMicrophoneMuted(muted: boolean): Promise<void> {
  return invoke('set_microphone_muted', { muted });
}

// ---- account, feed and commands (see src-tauri/src/account_commands.rs, bridge.rs) ----

export const accountStatus = () => invoke<AccountStatus>('account_status');

export const accountSignIn = (server: string, email: string, password: string) =>
  invoke<AccountStatus>('account_sign_in', { server, email, password });

/** Which optional sign-in methods the server offers (`auth_providers`). */
export const authProviders = (server: string) =>
  invoke<{ oidc: boolean; mail: boolean }>('auth_providers', { server });

/** Opens the server's single sign-on page in the system browser (`account_open_sso`). */
export const accountOpenSso = (server: string) => invoke<void>('account_open_sso', { server });

/** Emails a one-time sign-in code (the answer is the same whether or not the address has an account). */
export const accountRequestCode = (server: string, email: string) =>
  invoke<void>('account_request_code', { server, email });

/** Signs in with a one-time code, from email or handed over by the DM or operator. */
export const accountSignInCode = (server: string, code: string) =>
  invoke<AccountStatus>('account_sign_in_code', { server, code });

/** Starts a browser-approved sign-in: show `userCode`, offer `approveUrl`, then poll. */
export const accountDeviceStart = (server: string) =>
  invoke<DeviceStart>('account_device_start', { server });

/** One poll: `null` while pending; rejects with code `expired` when the request is gone. */
export const accountDevicePoll = (server: string, requestId: string, pollSecret: string) =>
  invoke<AccountStatus | null>('account_device_poll', { server, requestId, pollSecret });

/** Opens the approval page for a code in the system browser; Rust builds the address (`account_open_connect`). */
export const accountOpenConnect = (server: string, userCode: string) =>
  invoke<void>('account_open_connect', { server, userCode });

/** Opens the server's web app home page in the system browser; Rust builds the address (`account_open_home`). */
export const accountOpenHome = (server: string) => invoke<void>('account_open_home', { server });

/** Connects with the short code the join page showed (any server mode). */
export const accountConnectWithCode = (server: string, code: string) =>
  invoke<AccountStatus>('account_connect_with_code', { server, code });

/** Whether the developer sign-in forms are on (the app was started with VTT_DEV_SIGNIN). */
export const devSigninEnabled = () => invoke<boolean>('dev_signin_enabled');

export const accountSelectCampaign = (campaignId: string) =>
  invoke<AccountStatus>('account_select_campaign', { campaignId });

/** Changes the player's own name (the server validates it). */
export const accountRename = (name: string) => invoke<AccountStatus>('account_rename', { name });

/** Sets (or with `null` clears) your own portrait: `avatar:<id>` from an upload, or an emblem. */
export const accountSetAvatar = (avatar: string | null) =>
  invoke<AccountStatus>('account_set_avatar', { avatar });

/** Searches the campaign's recorded history (`records_search`). */
export const recordsSearch = (query: string) =>
  invoke<{ hits: import('./history.js').SearchHit[] }>('records_search', { query });

/** Recall (0.8.0): the DM's search over the campaign's memory, a result in context, and "the DM opened this". */
export const recallSearch = (query: string, sessions: string) =>
  invoke<import('@vtt-chat-app/shared').RecallResult>('recall_search', { query, sessions });
export const recallPassage = (passageId: string) =>
  invoke<import('@vtt-chat-app/shared').RecallContext>('recall_passage', { passageId });
export const recallMark = (target: { passageId: string } | { entryId: string }) =>
  invoke<void>('recall_mark', target);

/** Character portraits (0.9.3): the lines the bard uses, and the DM's hooks. */
export interface PortraitLine {
  id: string;
  text: string;
  source: 'sheet' | 'play' | 'hand';
  edited: boolean;
  /** False: read from the sheet and waiting; the bard does not get it yet. */
  approved: boolean;
}
export interface PortraitView {
  lines: PortraitLine[];
  hooks?: string[];
}
export const portraitCharacters = () =>
  invoke<{ characters: { id: string; userId: string; name: string }[] }>('portrait_characters');
export const portraitGet = (characterId: string) =>
  invoke<PortraitView>('portrait_get', { characterId });
export const portraitLineAdd = (characterId: string, text: string) =>
  invoke<PortraitView>('portrait_line_add', { characterId, text });
export const portraitLineEdit = (characterId: string, lineId: string, text: string) =>
  invoke<PortraitView>('portrait_line_edit', { characterId, lineId, text });
export const portraitLineAccept = (characterId: string, lineId: string) =>
  invoke<PortraitView>('portrait_line_accept', { characterId, lineId });
export const portraitLineRemove = (characterId: string, lineId: string) =>
  invoke<PortraitView>('portrait_line_remove', { characterId, lineId });

/** D&D Beyond sync (`ddb_api`): is it on, link a sheet, sync now, unlink. Answers the updated character. */
export const ddbStatus = () => invoke<{ enabled: boolean }>('ddb_api', { action: 'status' });
export const ddbAction = (action: 'link' | 'sync' | 'unlink', characterId: string, url?: string) =>
  invoke<{ character: unknown }>('ddb_api', { action, characterId, url });

/** Joins a campaign by invite code, or creates one, then switches to it (`account_add_campaign`). */
export const accountAddCampaign = (action: 'join' | 'create' | 'refresh', value: string) =>
  invoke<AccountStatus>('account_add_campaign', { action, value });

/** Signs out. `forgetServer` also drops the server address ("Change server"), so the sign-in screen starts blank. */
/** The weekly digest: whether the server can send it, and whether this account has it on. `enabled` sets it first. */
export const accountDigest = (enabled?: boolean) =>
  invoke<{ available: boolean; enabled: boolean }>('account_digest', { enabled: enabled ?? null });

export const accountSignOut = (forgetServer = false) =>
  invoke<AccountStatus>('account_sign_out', { forgetServer });

export const panelHydrate = () => invoke<Hydration>('panel_hydrate');

/** Sends a line (`chat_send`): a whisper when `to` is set, else public with an optional `kind` and `lang`. */
export const chatSend = (
  text: string,
  to?: string,
  kind?: string,
  lang?: string,
  speaker?: string,
) => invoke<void>('chat_send', { text, to, kind, lang, speaker });

/** A DM soundboard or voice-group command (`sync_command`); the server checks the sender is the DM. */
export const syncCommand = (t: string, data: Record<string, unknown>) =>
  invoke<void>('sync_command', { t, data });

export const recordingControl = (action: RecordingAction) =>
  invoke<void>('recording_control', { action });

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** A REST call relayed by Rust (`campaign_api`); `path` is relative to the campaign, e.g. `loot`. */
export const campaignApi = <T = unknown>(method: Method, path: string, body?: unknown) =>
  invoke<T>('campaign_api', { method, path, body });

/**
 * What the campaign switcher asks about a table the app is NOT in (`table_api`): its upcoming sessions, and the
 * person's own RSVP to one. Unlike `campaignApi` it is not scoped to the current campaign.
 */
export const tableSessions = (campaignId: string) =>
  invoke<{ sessions: SessionView[] }>('table_api', { action: 'sessions', campaignId });
export const tableRsvp = (campaignId: string, sessionId: string, status: RsvpStatus) =>
  invoke<unknown>('table_api', { action: 'rsvp', campaignId, sessionId, status });

/**
 * Asking to join a campaign (`join_api`, docs/architecture/CAMPAIGN-JOIN-REQUESTS.md). Not scoped to the
 * current campaign: `joinOpen` is for someone in none. Rejections are `{ code, message }`.
 */
export const joinOpen = () =>
  invoke<{ campaigns: OpenCampaignCard[] }>('join_api', { action: 'open' });
export const joinRequest = (campaignId: string, message?: string) =>
  invoke<{ status: 'pending' }>('join_api', { action: 'request', campaignId, message });
export const joinWithdraw = (campaignId: string) =>
  invoke<null>('join_api', { action: 'withdraw', campaignId });
export const joinList = (campaignId: string) =>
  invoke<{ allowJoin: boolean; requests: JoinRequestRow[] }>('join_api', {
    action: 'list',
    campaignId,
  });
export const joinDecide = (campaignId: string, requestId: string, approve: boolean) =>
  invoke<{ joined: boolean }>('join_api', {
    action: 'decide',
    campaignId,
    requestId,
    flag: approve,
  });
export const joinAllow = (campaignId: string, allow: boolean) =>
  invoke<unknown>('join_api', { action: 'allow', campaignId, flag: allow });

/** Adds a file to Lore Import's sources (`lore_upload`); `data` is the file as base64. */
export const loreUpload = (name: string, data: string) =>
  invoke<unknown>('lore_upload', { name, data });

/** A narration for Lore Import, recorded by Rust (`narration_*`). */
export interface NarrationStatus {
  phase: 'idle' | 'recording' | 'ready';
  elapsedMs: number;
  level: number;
  error: string | null;
}
export const narrationStart = (maxBytes: number) => invoke<void>('narration_start', { maxBytes });
export const narrationStop = () => invoke<void>('narration_stop');
export const narrationStatus = () => invoke<NarrationStatus>('narration_status');
export const narrationFinish = (campaignId: string) =>
  invoke<void>('narration_finish', { campaignId });
export const narrationDiscard = () => invoke<void>('narration_discard');

/** Attaches a picture or PDF to the DM's notes (`gm_note_upload`); `data` is the file as base64. */
export const gmNoteUpload = (name: string, data: string) =>
  invoke<{ file: GmNoteFile }>('gm_note_upload', { name, data });

/** Opens a web link in the system's default browser (`open_external_link`); anything but http(s) is refused. */
export const openExternalLink = (url: string) => invoke<void>('open_external_link', { url });

/** Adds a picture to a picture handout (`handout_add_image`); `data` is the file as base64. */
export const handoutAddImage = (handoutId: string, name: string, data: string) =>
  invoke<{ handout: { id: string } }>('handout_add_image', { handoutId, name, data });

/** Uploads a picture or PDF as a new handout (`handout_upload`); `data` is the file as base64. */
export const handoutUpload = (title: string, kind: 'image' | 'pdf', name: string, data: string) =>
  invoke<{ handout: { id: string } }>('handout_upload', { title, kind, name, data });

/**
 * Uploads a sound clip (`sound_upload`) to the DM's own library: a new sound, or with `soundId` one more take of an
 * existing sound. `data` is the file as base64.
 */
export const soundUpload = (input: {
  soundId?: string;
  name: string;
  category: 'effect' | 'ambience' | 'music';
  filename: string;
  data: string;
}) =>
  invoke<{ sound: { id: string; name: string; category: string } }>('sound_upload', {
    soundId: input.soundId ?? null,
    name: input.name,
    category: input.category,
    filename: input.filename,
    data: input.data,
  });

/** Whether the DM also hears effects on their own speakers (`soundboard_monitor_set`). */
export const soundboardMonitorSet = (on: boolean) => invoke<void>('soundboard_monitor_set', { on });

/** The picture on the system clipboard as base64 PNG, or `null` if there is none (`clipboard_picture`). */
export const clipboardPicture = () => invoke<string | null>('clipboard_picture');

/** An image the server holds, as a `data:` URL (`campaign_file`). */
export const campaignFile = (path: string) => invoke<string>('campaign_file', { path });

/** Tells Rust this window has painted, so it can be shown (windows start hidden to avoid a blank flash). */
export const windowReady = () => invoke<void>('window_ready');

/** The `vtt-chat://connect` link that opened the app, once (`take_pending_connect`). */
export const takePendingConnect = () => invoke<ConnectLink | null>('take_pending_connect');

/** A connect link arrived while the app was running. It fills the form; it never signs in. */
export function onConnectLink(handler: (link: ConnectLink) => void): Promise<UnlistenFn> {
  return listen<ConnectLink>('deeplink:connect', (event) => handler(event.payload));
}

/** Asks the signed-in server for a newer client; `null` is up to date (`update_check`). */
export const updateCheck = () => invoke<UpdateInfo | null>('update_check');
/** Whether this player also wants dev builds (off by default: releases only). */
export const updateDevBuildsGet = () => invoke<boolean>('update_dev_builds_get');
export const updateDevBuildsSet = (enabled: boolean) =>
  invoke<void>('update_dev_builds_set', { enabled });
/** False when this install cannot update itself from the app, e.g. a `.deb` with no `pkexec` (`update_can_install`). */
export const updateCanInstall = () => invoke<boolean>('update_can_install');
/** Opens the server's download page in the browser (`update_open_download`). */
export const updateOpenDownload = () => invoke<void>('update_open_download');
/** Installs what `updateCheck` found, then the app restarts itself (`update_install`). */
type InstallResult =
  { kind: 'restarting' | 'cancelled' | 'use-download-page' } | { kind: 'failed'; message: string };
export const updateInstall = () => invoke<InstallResult | null>('update_install');

/** Every character voice and tone preset (names, labels, icons, tips), from the app's `voices.json`. */
export const voiceCatalog = () => invoke<VoiceCatalog>('voice_catalog');
/** The DM's character voice (`voice_effect_set`); `normal` turns the effect off. Rejects if not in voice. */
export const voiceEffectSet = (name: string) => invoke<void>('voice_effect_set', { name });
export const voiceEffectGet = () => invoke<string>('voice_effect_get');
export function onVoiceEffect(handler: (name: string) => void): Promise<UnlistenFn> {
  return listen<string>('voice:effect', (event) => handler(event.payload));
}

/** How many stingers are sounding now (a one-shot until its clip ends, a loop until it is stopped). DM app only. */
export function onSoundboardActive(handler: (stingers: number) => void): Promise<UnlistenFn> {
  return listen<{ stingers?: number }>('soundboard:active', (event) =>
    handler(Number(event.payload?.stingers ?? 0)),
  );
}

export const autostartEnabled = () => invoke<boolean>('autostart_enabled');
export const autostartSet = (enabled: boolean) => invoke<void>('autostart_set', { enabled });

/** A help guide for this server (the server holds the Markdown; pictures arrive as data URLs). */
export type HelpResult =
  | { state: 'ready'; text: string; images: Record<string, string>; fromCache: boolean }
  | { state: 'missing' }
  | { state: 'failed' };
export const helpFetch = (guide: 'player' | 'dm') => invoke<HelpResult>('help_fetch', { guide });

export const panelOpen = (name: string) => invoke<void>('panel_open', { name });
/** Closes every open panel window (not the main one): switching campaign leaves none of the old campaign open. */
export const panelCloseAll = () => invoke<void>('panel_close_all');

export function onSyncEvent(handler: (event: SyncEvent) => void): Promise<UnlistenFn> {
  return listen<SyncEvent>(SYNC_EVENT, (event) => handler(event.payload));
}

/** Sign-in, sign-out, campaign choice, or a session the server ended: re-read `accountStatus`. */
export function onAccountChanged(handler: () => void): Promise<UnlistenFn> {
  return listen('account:changed', () => handler());
}

/**
 * The sync socket ended for good: `revoked` (session gone) or `incompatible-server` (the server refused this
 * app's protocol with `update_required`, so only an app update helps). `revoked` also fires `account:changed`.
 */
export function onSessionSignedOut(handler: (reason: string) => void): Promise<UnlistenFn> {
  return listen<string>('session:signed-out', (event) => handler(event.payload));
}

export function onAccountError(handler: (error: AccountError) => void): Promise<UnlistenFn> {
  return listen<AccountError>(ACCOUNT_ERROR_EVENT, (event) => handler(event.payload));
}

/** Tauri rejects with whatever the command returned; account commands return `{ code, message }`. */
export function accountErrorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return typeof error === 'string' ? error : 'Something went wrong.';
}

export interface AudioDeviceList {
  inputs: { id: string; name: string }[];
  outputs: { id: string; name: string }[];
  chosenInput: string | null;
  chosenOutput: string | null;
}

/** The microphones and speakers the system offers, and which ones are chosen. */
export const audioDevices = () => invoke<AudioDeviceList>('audio_devices');

/** Picks the microphone (`input`) or speaker (`output`); `null` is the system default. */
export const audioDeviceChoose = (kind: 'input' | 'output', id: string | null) =>
  invoke<void>('audio_device_choose', { kind, id });

/** Which audio engine is chosen (for the next call) and which this call uses (`null` when not in voice). */
export interface AudioEngineState {
  engine: 'mixer' | 'platform';
  active: 'mixer' | 'platform' | null;
  micGain: number;
  /** Adjust the microphone volume automatically (chosen for the next call). */
  autoGain: boolean;
  /** The player wears headphones: no echo cancelling, so the top of the voice is kept (next call). */
  headphones: boolean;
  /** Background-noise filter strength (new engine only). */
  noiseFilter: NoiseFilterLevel;
  /** The tone of your voice as others hear it (new engine only). */
  voicePreset: string;
  volumes: Record<string, number>;
}
export const audioEngine = () => invoke<AudioEngineState>('audio_engine');
export const audioEngineSet = (engine: 'mixer' | 'platform') =>
  invoke<void>('audio_engine_set', { engine });
/** Microphone volume, 0 to 4 (new engine only). */
export const micGainSet = (gain: number) => invoke<void>('mic_gain_set', { gain });
/** Background-noise filter strength; saved, and applied now if the new engine is in a call. */
export const noiseFilterSet = (level: NoiseFilterLevel) =>
  invoke<void>('noise_filter_set', { level });
/** The tone of your voice; saved, and applied now if the new engine is in a call. */
export const voicePresetSet = (preset: string) => invoke<void>('voice_preset_set', { preset });
/** The voice test: record 3 to 10 s, then play it back in any tone. Nothing is saved or sent. */
export const voiceTestRecord = (seconds: number) => invoke<void>('voice_test_record', { seconds });
export const voiceTestPlay = (preset: string) => invoke<void>('voice_test_play', { preset });
export const voiceTestStop = () => invoke<void>('voice_test_stop');
export const voiceTestClear = () => invoke<void>('voice_test_clear');
export const voiceTestStatus = () => invoke<VoiceTestStatus>('voice_test_status');
/** Automatic microphone volume on or off; takes effect the next time you join voice. */
export const autoGainSet = (on: boolean) => invoke<void>('auto_gain_set', { on });
/** Headphones on or off (echo cancelling off or on); takes effect the next time you join voice. */
export const headphonesSet = (on: boolean) => invoke<void>('headphones_set', { on });
/** The microphone's level right now, 0 to 1, or `null` when the new engine is not running. */
export const micLevel = () => invoke<number | null>('mic_level');
/** One person's volume, 0 to 2 (new engine only). */
export const playerVolumeSet = (userId: string, gain: number) =>
  invoke<void>('player_volume_set', { userId, gain });

/** Uploads a shrunken portrait (base64) and returns its id. */
export const avatarUpload = (data: string) => invoke<{ id: string }>('avatar_upload', { data });

/** A portrait as a `data:` URL (the window may not fetch from the network). */
export const avatarImage = (id: string) => invoke<string>('avatar_image', { id });

/** The DM's volume for stingers and for scenes (0 to 1 each), applied as each sound starts. */
export const soundboardLevelsSet = (stingers: number, scenes: number) =>
  invoke<void>('soundboard_levels_set', { stingers, scenes });

/** How this app's version relates to the server's, by MAJOR.MINOR. Never rejects: failure is `unknown`. */
export type VersionRelation = 'match' | 'patchDiffers' | 'appOlder' | 'appNewer' | 'unknown';
export interface VersionCheck {
  appVersion: string;
  serverVersion: string | null;
  relation: VersionRelation;
  /** What the server runs (protocol 7); `null` from an older server, which the app reads as everything. */
  features?: unknown;
}
/** Asks the saved server (or `server`, on the signed-out screen) for its version (`server_version_check`). */
export const serverVersionCheck = (server?: string) =>
  invoke<VersionCheck>('server_version_check', { server: server ?? null });

/**
 * Plays one clip on this computer's speakers only (the scene editor's Test): nothing goes to the table or the
 * server. `playId` must start with `preview-`.
 */
export const soundboardPreviewPlay = (
  playId: string,
  takeId: string,
  looping: boolean,
  volume: number,
) => invoke<void>('soundboard_preview_play', { playId, takeId, looping, volume });
/** Stops one preview sound, or every preview sound with no id. */
export const soundboardPreviewStop = (playId?: string) =>
  invoke<void>('soundboard_preview_stop', { playId: playId ?? null });

/** Quits the app (the update-needed screen's way out; the tray's Quit does the same). */
export const appQuit = () => invoke<void>('app_quit');
