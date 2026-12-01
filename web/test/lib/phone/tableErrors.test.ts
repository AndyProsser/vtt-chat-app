import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/lib/api.js';
import { tableProblem } from '../../../src/lib/phone/tableErrors.js';

const fail = (code: string, status: number, message = code) => new ApiError(code, message, status);

describe('tableProblem', () => {
  it('turns a wrong or expired code into a sentence', () => {
    expect(tableProblem(fail('invite_invalid', 400), 'x')).toMatch(/isn’t valid any more/);
  });

  it('turns a rate limit into a sentence, 429 or not', () => {
    expect(tableProblem(fail('rate_limited', 429, 'too many attempts'), 'x')).toMatch(/Too many/);
  });

  it('says who may create tables when the server refuses', () => {
    expect(tableProblem(fail('forbidden', 403), 'x')).toMatch(/not open to everyone/);
  });

  it('uses the fallback for anything else, and for errors that are not the server’s', () => {
    expect(tableProblem(fail('boom', 500), 'Try again.')).toBe('Try again.');
    expect(tableProblem(new Error('network'), 'Try again.')).toBe('Try again.');
  });
});
