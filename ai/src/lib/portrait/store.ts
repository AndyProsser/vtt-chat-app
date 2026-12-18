import type { PortraitLine } from './rules.js';

/** The player's own writing, by field name. All of it is private: only the sheet-reading job sees it. */
export type StoryFields = Record<string, string>;

export interface StoredStory {
  characterId: string;
  story: StoryFields;
  hash: string;
  /** The hash the portrait was last written from; different means there is something new to read. */
  readHash: string;
  /** For the Game Master only: secrets and threads worth pulling. */
  hooks: string[];
  /** The player wrote too little to make much of. */
  thin: boolean;
  nudgedAt: number | null;
  nudgedRecordingId: string | null;
  featuredAt: number | null;
  featuredRecordingId: string | null;
}

export interface PortraitCharacter {
  id: string;
  userId: string;
  name: string;
  race: string | null;
  className: string | null;
}

export interface NewPortraitLine {
  characterId: string;
  text: string;
  source: PortraitLine['source'];
  at: number;
}

export interface PortraitStore {
  /** Every character in the campaign, linked or not. */
  campaignCharacters(campaignId: string): Promise<PortraitCharacter[]>;

  /** Keeps the sheet's writing. True when its hash differs from the one kept, so it is worth reading. */
  putStory(characterId: string, story: StoryFields, hash: string, at: number): Promise<boolean>;
  getStory(characterId: string): Promise<StoredStory | undefined>;
  /** The campaign's stories that changed since they were last read. */
  unreadStories(campaignId: string): Promise<StoredStory[]>;
  markRead(characterId: string, hash: string, hooks: string[], thin: boolean): Promise<void>;
  markFeatured(characterId: string, recordingId: string, at: number): Promise<void>;
  markNudged(characterId: string, recordingId: string, at: number): Promise<void>;

  /** Every line, removed and unproven ones too, oldest first. */
  lines(characterId: string): Promise<PortraitLine[]>;
  getLine(lineId: string): Promise<PortraitLine | undefined>;
  addLine(line: NewPortraitLine): Promise<PortraitLine>;
  /** A person's own words: the line stays as written from then on. */
  editLine(lineId: string, text: string): Promise<void>;
  /** The bard may use this line read from the sheet. */
  approveLine(lineId: string): Promise<void>;
  /** Kept, so it is not suggested again. */
  removeLine(lineId: string): Promise<void>;
  /** Swaps the sheet lines nobody has accepted, edited or removed for new ones. */
  replaceSheetLines(characterId: string, texts: readonly string[]): Promise<void>;
  /** Which lines this recording showed; replaces what it said before, so a reprocess never counts twice. */
  setSightings(recordingId: string, lineIds: readonly string[]): Promise<void>;
}
