import { PhoneOff, Play } from 'lucide-react';

import { WARNING_TEXT } from '../consts/tableNotices.js';
import { useNow } from '../hooks/useNow.js';
import { useTableNotices } from '../hooks/useTableNotices.js';
import {
  recordingControl,
  statusSet,
  tableDismiss,
  tableHangUpAll,
  tableStay,
} from '../lib/tauriBridge.js';

const run = (action: Promise<unknown>) => void action.catch(console.error);

/** The "Still there?" countdown, and the offers to hang up after a recording or to resume a paused one. */
export function TableNoticeBanners({ dm }: { dm: boolean }) {
  const { warning, offerHangUp, offerResume } = useTableNotices();
  const now = useNow(warning !== null, 500);
  const left = warning ? Math.max(0, Math.ceil((warning.deadlineMs - now) / 1000)) : 0;
  return (
    <>
      {warning && (
        <div className="vtt-aside vtt-table-notice" role="alert">
          <PhoneOff size={14} aria-hidden />
          <span className="vtt-aside-text">
            <strong>{WARNING_TEXT[warning.reason]}</strong> Going offline in {left}s.
          </span>
          <button type="button" className="vtt-pill" onClick={() => run(tableStay())}>
            Stay connected
          </button>
          <button type="button" className="vtt-pill" onClick={() => run(statusSet('offline'))}>
            Hang up now
          </button>
          {dm && warning.reason === 'dm-hang-up' && (
            <button type="button" className="vtt-pill" onClick={() => run(tableHangUpAll(true))}>
              Cancel for everyone
            </button>
          )}
        </div>
      )}
      {!warning && offerHangUp && (
        <div className="vtt-aside vtt-table-notice" role="status">
          <PhoneOff size={14} aria-hidden />
          <span className="vtt-aside-text">The recording has stopped.</span>
          <button type="button" className="vtt-pill" onClick={() => run(statusSet('offline'))}>
            Hang up
          </button>
          <button type="button" className="vtt-pill" onClick={() => run(tableDismiss('hang-up'))}>
            Not yet
          </button>
        </div>
      )}
      {offerResume && (
        <div className="vtt-aside vtt-table-notice" role="status">
          <Play size={14} aria-hidden />
          <span className="vtt-aside-text">The recording is still paused.</span>
          <button
            type="button"
            className="vtt-pill"
            onClick={() => run(recordingControl('resume'))}
          >
            Resume recording
          </button>
          <button type="button" className="vtt-pill" onClick={() => run(tableDismiss('resume'))}>
            Not yet
          </button>
        </div>
      )}
    </>
  );
}
