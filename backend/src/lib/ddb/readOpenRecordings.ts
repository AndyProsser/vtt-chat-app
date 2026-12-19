import { CHARACTER_READING_INTERVAL_MS } from '../../consts/index.js';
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

/**
 * Reads the open recordings' sheets on a timer. A pass still running when the next is due is left to finish, so a slow
 * D&D Beyond is never asked twice over.
 */
export function startSheetReadings(
  recordings: Pick<RecordingState, 'open' | 'current'>,
  ddb: Pick<DdbSyncService, 'snapshot'>,
  onError: (error: unknown) => void,
): NodeJS.Timeout {
  let reading = false;
  return setInterval(() => {
    if (reading) return;
    reading = true;
    void readOpenRecordings(recordings, ddb)
      .catch(onError)
      .finally(() => (reading = false));
  }, CHARACTER_READING_INTERVAL_MS).unref();
}
