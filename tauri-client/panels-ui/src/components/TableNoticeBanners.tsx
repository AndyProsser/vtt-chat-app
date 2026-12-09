import { PhoneOff, Play } from 'lucide-react';

import { WARNING_TEXT } from '../consts/tableNotices.js';
import { useNow } from '../hooks/useNow.js';
import { useTableNotices } from '../hooks/useTableNotices.js';
import {
  recordingControl,
  statusSet,
  statusVoiceProblemDismiss,
  tableDismissResume,
  tableEndSession,
  tableStay,
} from '../lib/tauriBridge.js';
import { useStatusStore } from '../lib/statusStore.js';
import { NoticeButton } from './NoticeButton.js';

const run = (action: Promise<unknown>) => void action.catch(console.error);
const hangUp = () => run(statusSet('offline'));
const HANG_UP_TIP = 'Leave voice. Chat stays connected';

/** The "Still there?" and End Session countdowns, "Session over", and the offer to resume a paused recording. */
export function TableNoticeBanners({ dm }: { dm: boolean }) {
  const { warning, offerHangUp, afterRecording, offerResume } = useTableNotices();
  const voiceProblem = useStatusStore((state) => state.voiceProblem);
  const now = useNow(warning !== null, 500);
  const left = warning ? Math.max(0, Math.ceil((warning.deadlineMs - now) / 1000)) : 0;
  return (
    <>
      {voiceProblem && (
        <div className="vtt-aside vtt-table-notice" role="alert">
          <PhoneOff size={14} aria-hidden />
          <span className="vtt-aside-text">{voiceProblem}</span>
          <NoticeButton tip="Hide this message" onClick={() => run(statusVoiceProblemDismiss())}>
            Dismiss
          </NoticeButton>
        </div>
      )}
      {warning && (
        <div className="vtt-aside vtt-table-notice" role="alert">
          <PhoneOff size={14} aria-hidden />
          {warning.reason === 'dm-hang-up' ? (
            <>
              <span className="vtt-aside-text">{WARNING_TEXT[warning.reason]}</span>
              <NoticeButton
                tip={`Stay in voice. Otherwise you are hung up in ${left}s`}
                onClick={() => run(tableStay())}
              >
                {`Stay (${left}s)`}
              </NoticeButton>
              <NoticeButton tip={HANG_UP_TIP} onClick={hangUp}>
                Hang Up
              </NoticeButton>
            </>
          ) : (
            <>
              <span className="vtt-aside-text">
                <strong>{WARNING_TEXT[warning.reason]}</strong> Going offline in {left}s.
              </span>
              <NoticeButton tip="Stay in voice" onClick={() => run(tableStay())}>
                Stay connected
              </NoticeButton>
              <NoticeButton tip={HANG_UP_TIP} onClick={hangUp}>
                Hang up now
              </NoticeButton>
            </>
          )}
        </div>
      )}
      {!warning && offerHangUp && (
        <div className="vtt-aside vtt-table-notice" role="status">
          <PhoneOff size={14} aria-hidden />
          <span className="vtt-aside-text">
            {afterRecording ? 'Session over. Recording will process soon.' : 'Session over.'}
          </span>
          {dm && (
            <NoticeButton
              tip="Hang up now, and give everyone else a minute to stay"
              onClick={() => run(tableEndSession())}
            >
              End Session
            </NoticeButton>
          )}
          <NoticeButton tip={HANG_UP_TIP} onClick={hangUp}>
            Hang Up
          </NoticeButton>
        </div>
      )}
      {offerResume && (
        <div className="vtt-aside vtt-table-notice" role="status">
          <Play size={14} aria-hidden />
          <span className="vtt-aside-text">The recording is still paused.</span>
          <NoticeButton tip="Carry on recording" onClick={() => run(recordingControl('resume'))}>
            Resume recording
          </NoticeButton>
          <NoticeButton tip="Ask again in 10 minutes" onClick={() => run(tableDismissResume())}>
            Not yet
          </NoticeButton>
        </div>
      )}
    </>
  );
}
