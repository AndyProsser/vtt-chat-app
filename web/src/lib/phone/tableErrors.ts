import { ApiError } from '../api.js';

const MESSAGES: Record<string, string> = {
  invite_invalid: 'That code isn’t valid any more. Ask your DM for a new one.',
  rate_limited: 'Too many attempts. Wait a few minutes and try again.',
  forbidden: 'Creating tables is not open to everyone on this server. Ask the person who runs it.',
};

/** A sentence for a failed create or join: the server's codes in plain words, anything else the caller's fallback. */
export function tableProblem(err: unknown, fallback: string): string {
  return (err instanceof ApiError && MESSAGES[err.code]) || fallback;
}
