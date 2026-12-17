import type { LoreReviewItem } from '../types/lore.js';

/**
 * The stages of Lore Import's review (0.9.2), in the order the DM goes through them: from what only the DM sees to what
 * players will. Whispers join with the prepared-whispers shelf.
 */
export type LoreStage = 'notes' | 'memory' | 'handouts' | 'loot';

export const LORE_STAGES: readonly LoreStage[] = ['notes', 'memory', 'handouts', 'loot'];

/** The stage a suggestion is reviewed in, or null for a kind the review does not show yet. */
export function loreStageOf(item: LoreReviewItem): LoreStage | null {
  switch (item.kind) {
    // Which of two sources is right about a section is a decision about the notes.
    case 'notes':
    case 'contradiction':
      return 'notes';
    case 'memory':
      return 'memory';
    case 'handout':
      return 'handouts';
    case 'loot':
      return 'loot';
    default:
      return null;
  }
}

/** The stages that have suggestions, in review order, each with its suggestions in the order given. */
export function loreStages(
  items: readonly LoreReviewItem[],
): { stage: LoreStage; items: LoreReviewItem[] }[] {
  return LORE_STAGES.map((stage) => ({
    stage,
    items: items.filter((item) => loreStageOf(item) === stage),
  })).filter((s) => s.items.length > 0);
}
