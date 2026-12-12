import { describe, expect, it, vi } from 'vitest';

import { createPool } from '../../../src/lib/records/postgresRecordsStore.js';

describe('createPool', () => {
  it('logs a dropped idle connection instead of letting it end the process', async () => {
    const pool = createPool('postgres://nobody@127.0.0.1:1/none');
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // pg emits this when Postgres closes an idle connection; with no listener Node throws it as uncaught.
    expect(() => pool.emit('error', new Error('terminating connection'))).not.toThrow();
    expect(String(logged.mock.calls[0]?.[0])).toContain('terminating connection');
    logged.mockRestore();
    await pool.end();
  });
});
