import { STATE_TEXT_MAX } from '../consts/index.js';
import type { DdbStory } from '../types/index.js';

const record = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

const text = (v: unknown): string =>
  typeof v === 'string' ? v.trim().slice(0, STATE_TEXT_MAX.story) : '';

/**
 * What the player wrote about the character. All of it is treated as secret by whoever keeps it: a secret can sit in any
 * box. A missing field is empty.
 */
export function parseStory(data: unknown): DdbStory {
  const notes = record(record(data).notes);
  const traits = record(record(data).traits);
  const background = record(record(data).background);
  return {
    backstory: text(notes.backstory),
    allies: text(notes.allies),
    organisations: text(notes.organizations),
    enemies: text(notes.enemies),
    otherNotes: text(notes.otherNotes),
    personality: text(traits.personalityTraits),
    ideals: text(traits.ideals),
    bonds: text(traits.bonds),
    flaws: text(traits.flaws),
    appearance: text(traits.appearance),
    background:
      text(record(background.definition).name) || text(record(background.customBackground).name),
  };
}
