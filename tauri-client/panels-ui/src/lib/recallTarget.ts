import type { RecallPassage } from '@vtt-chat-app/shared';

import { requestNotesHeading } from './notesRequest.js';
import { handoutViewOpen, panelOpen, sessionViewOpen } from './tauriBridge.js';

/**
 * Where a Recall result came from, and how to open the real thing (Andy, 2026-12-07: a PDF's extracted text is a
 * poor thing to read, so the result opens its source). Chat and imported lore have no place of their own to open.
 */
export interface RecallTarget {
  label: string;
  open: () => Promise<void>;
}

export function recallTarget(p: RecallPassage): RecallTarget | null {
  switch (p.source) {
    case 'handout':
      return p.ref ? { label: 'Open handout', open: () => handoutViewOpen(p.ref!) } : null;
    case 'dm-notes':
      return {
        label: 'Open in DM Notes',
        open: () => {
          requestNotesHeading(p.ref ?? '');
          return panelOpen('campaign');
        },
      };
    case 'notes':
    case 'dm-summary':
      return p.recordingId
        ? { label: 'Open session', open: () => sessionViewOpen(p.recordingId!, 'notes') }
        : null;
    case 'transcript':
      return p.recordingId
        ? { label: 'Open session', open: () => sessionViewOpen(p.recordingId!) }
        : null;
    default:
      return null;
  }
}
