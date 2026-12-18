import { randomUUID } from 'node:crypto';

import type { PortraitLine } from './rules.js';
import type {
  NewPortraitLine,
  PortraitCharacter,
  PortraitStore,
  StoredStory,
  StoryFields,
} from './store.js';

const blank = (characterId: string): StoredStory => ({
  characterId,
  story: {},
  hash: '',
  readHash: '',
  hooks: [],
  thin: false,
  nudgedAt: null,
  nudgedRecordingId: null,
  featuredAt: null,
  featuredRecordingId: null,
});

export class MemoryPortraitStore implements PortraitStore {
  characters: (PortraitCharacter & { campaignId: string })[] = [];
  private stories = new Map<string, StoredStory>();
  private kept: Omit<PortraitLine, 'sightings'>[] = [];
  private sightings = new Map<string, Set<string>>();

  campaignCharacters = async (campaignId: string) =>
    this.characters
      .filter((c) => c.campaignId === campaignId)
      .map(({ id, userId, name, race, className }) => ({ id, userId, name, race, className }));

  private story(characterId: string): StoredStory {
    let s = this.stories.get(characterId);
    if (!s) this.stories.set(characterId, (s = blank(characterId)));
    return s;
  }

  putStory = async (characterId: string, story: StoryFields, hash: string) => {
    const s = this.story(characterId);
    if (s.hash === hash) return false;
    Object.assign(s, { story: { ...story }, hash });
    return true;
  };
  getStory = async (characterId: string) => structuredClone(this.stories.get(characterId));
  unreadStories = async (campaignId: string) => {
    const ids = new Set((await this.campaignCharacters(campaignId)).map((c) => c.id));
    return structuredClone(
      [...this.stories.values()].filter((s) => ids.has(s.characterId) && s.hash !== s.readHash),
    );
  };
  markRead = async (characterId: string, hash: string, hooks: string[], thin: boolean) =>
    void Object.assign(this.story(characterId), { readHash: hash, hooks: [...hooks], thin });
  markFeatured = async (characterId: string, recordingId: string, at: number) =>
    void Object.assign(this.story(characterId), {
      featuredAt: at,
      featuredRecordingId: recordingId,
    });
  markNudged = async (characterId: string, recordingId: string, at: number) =>
    void Object.assign(this.story(characterId), { nudgedAt: at, nudgedRecordingId: recordingId });

  private view = (l: Omit<PortraitLine, 'sightings'>): PortraitLine => ({
    ...l,
    sightings: [...this.sightings.values()].filter((ids) => ids.has(l.id)).length,
  });
  lines = async (characterId: string) =>
    this.kept.filter((l) => l.characterId === characterId).map(this.view);
  getLine = async (lineId: string) => this.kept.filter((l) => l.id === lineId).map(this.view)[0];
  addLine = async ({ characterId, text, source }: NewPortraitLine) => {
    const line = {
      id: randomUUID(),
      characterId,
      text,
      source,
      edited: false,
      removed: false,
      approved: false,
    };
    this.kept.push(line);
    return this.view(line);
  };
  editLine = async (lineId: string, text: string) => {
    const l = this.kept.find((x) => x.id === lineId);
    if (l) Object.assign(l, { text, edited: true });
  };
  approveLine = async (lineId: string) => {
    const l = this.kept.find((x) => x.id === lineId);
    if (l) l.approved = true;
  };
  removeLine = async (lineId: string) => {
    const l = this.kept.find((x) => x.id === lineId);
    if (l) l.removed = true;
  };
  replaceSheetLines = async (characterId: string, texts: readonly string[]) => {
    this.kept = this.kept.filter(
      (l) =>
        l.characterId !== characterId ||
        l.source !== 'sheet' ||
        l.approved ||
        l.edited ||
        l.removed,
    );
    for (const text of texts) await this.addLine({ characterId, text, source: 'sheet', at: 0 });
  };
  setSightings = async (recordingId: string, lineIds: readonly string[]) =>
    void this.sightings.set(recordingId, new Set(lineIds));
}
