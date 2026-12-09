import { historyTabOf, type RecallPassage } from '@vtt-chat-app/shared';

import { clock } from './history.js';
import { requestNotesHeading } from './notesRequest.js';
import { requestView } from './viewRequest.js';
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
      return p.ref
        ? {
            label: p.page ? `Open handout, page ${p.page}` : 'Open handout',
            open: () => {
              if (p.page) requestView('pdf', p.ref!, p.page);
              return handoutViewOpen(p.ref!);
            },
          }
        : null;
    case 'dm-notes':
      return {
        label: p.mediaId && p.page ? `Open PDF in DM Notes, page ${p.page}` : 'Open in DM Notes',
        open: () => {
          requestNotesHeading(p.ref ?? '');
          // A PDF attachment's page: the Notes open the file's preview, which reads the page request.
          if (p.mediaId && p.page) {
            requestView('pdf', p.mediaId, p.page);
            requestView('notes-file', '', p.mediaId);
          }
          return panelOpen('campaign');
        },
      };
    case 'notes':
    case 'dm-summary':
      return p.recordingId
        ? { label: 'Open session', open: () => sessionViewOpen(p.recordingId!, 'notes') }
        : null;
    case 'tale':
      // `ref` is `kind:subject` (session:, chapter:2, character:Mira); the kind names the tab the tale is on.
      return p.recordingId
        ? {
            label: 'Open session',
            open: () => sessionViewOpen(p.recordingId!, historyTabOf((p.ref ?? '').split(':')[0]!)),
          }
        : null;
    case 'transcript':
      // The transcript tab is the DM's and needs "Include dev builds"; without it the session opens on its tale.
      return p.recordingId
        ? {
            label: p.atMs !== null ? `Open session at ${clock(p.atMs)}` : 'Open session',
            open: () => {
              if (p.atMs !== null) requestView('transcript', p.recordingId!, p.atMs);
              return sessionViewOpen(p.recordingId!, 'transcript');
            },
          }
        : null;
    default:
      return null;
  }
}
