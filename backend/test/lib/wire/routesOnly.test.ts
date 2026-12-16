import { describe, expect, it } from 'vitest';

import {
  buildContract,
  contractFile,
  routesOnlyViolations,
} from '../../../src/lib/wire/contract.js';

// A patch may add REST routes and nothing else (Andy, 2026-12-16).
describe('routesOnlyViolations', () => {
  const contract = buildContract();
  const before = contractFile(contract);
  const after = (change: Partial<typeof contract>) => contractFile({ ...contract, ...change });

  it('allows nothing changed, and an added route', () => {
    expect(routesOnlyViolations(before, before)).toEqual([]);
    expect(
      routesOnlyViolations(
        before,
        after({ restRoutes: [...contract.restRoutes, 'x.ts GET /new'] }),
      ),
    ).toEqual([]);
  });

  it('refuses a removed route, naming it', () => {
    const [gone, ...rest] = contract.restRoutes;
    expect(routesOnlyViolations(before, after({ restRoutes: rest }))).toEqual([
      `route removed: ${gone}`,
    ]);
  });

  it('refuses an added event and a renamed one', () => {
    expect(
      routesOnlyViolations(
        before,
        after({ serverEvents: [...contract.serverEvents, 'new.thing'] }),
      ),
    ).toEqual(['event added: new.thing']);
    const [first, ...rest] = contract.serverEvents;
    expect(
      routesOnlyViolations(before, after({ serverEvents: [...rest, 'renamed.thing'] })),
    ).toEqual([`event removed: ${first}`, 'event added: renamed.thing']);
  });

  it('refuses a changed frame schema even when no frame was added', () => {
    const frames = { ...contract.clientFrames, auth: { type: 'string' } };
    expect(routesOnlyViolations(before, after({ clientFrames: frames }))).toEqual([
      'client frames changed',
    ]);
  });

  it('refuses a protocol version change', () => {
    expect(
      routesOnlyViolations(before, after({ protocolVersion: contract.protocolVersion + 1 })),
    ).toEqual(['protocol version changed']);
  });

  it('refuses a committed file from before this check existed', () => {
    const { framesHash: _framesHash, ...old } = before;
    expect(routesOnlyViolations(old, before)).toEqual(['client frames changed']);
  });
});
