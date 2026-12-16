/**
 * Limits the server enforces and the apps must show the same way (a clip too big, a handout with too many
 * pictures). They live here so the backend and the panels cannot drift apart: change one number, both change.
 * Values that only one module uses stay in that module.
 */

/** One soundboard clip. (An account's whole sound library is a server-only limit.) */
export const MAX_SOUND_BYTES = 5 * 1024 * 1024;
/** Buttons on one soundboard board. */
export const MAX_BOARD_BUTTONS = 60;
/** Sounds layered in one scene. */
export const MAX_SCENE_LAYERS = 12;
/** A text handout, in characters. */
export const MAX_TEXT_HANDOUT_CHARS = 20_000;
/** Pictures in one picture handout (a PDF handout is one file). */
export const MAX_HANDOUT_IMAGES = 12;
/** The note a player may add when asking to join a campaign (docs/architecture/CAMPAIGN-JOIN-REQUESTS.md). */
export const MAX_JOIN_MESSAGE = 280;

/** The welcome whisper's note: a chat line's limit, so a send can never fail validation. */
export const WELCOME_NOTE_MAX = 4000;
