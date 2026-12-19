import type { RecordingState } from '../recording/recordingState.js';
import type { DdbSyncService } from './ddbSyncService.js';

/** Reads the players' sheets for every recording that is open now. One campaign failing does not stop the rest. */
export async function readOpenRecordings(
  recordings: Pick<RecordingState, 'open' | 'current'>,
  ddb: Pick<DdbSyncService, 'snapshot'>,
): Promise<void> {
  await Promise.allSettled(
    recordings.open().map(async ([campaignId]) => {
      const current = recordings.current(campaignId);
      if (current) await ddb.snapshot(campaignId, current.recordingId, 'during');
    }),
  );
}
