export type ErrorCode =
  | 'invalid_input'
  | 'email_taken'
  | 'consent_required'
  | 'invalid_credentials'
  | 'invalid_token'
  | 'session_invalid'
  | 'forbidden'
  | 'not_found'
  | 'invite_invalid'
  | 'conflict'
  | 'too_large'
  | 'unsupported_media'
  | 'dm_must_transfer'
  /** Recall is switched off on this server (0.8.0). */
  | 'recall_off';

/** An expected, reportable failure (as opposed to a bug). The HTTP layer maps `code` to a status. */
export class DomainError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string = code,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}
