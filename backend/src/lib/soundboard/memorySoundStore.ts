import {
  EMPTY_SOUND_PREFS,
  type Board,
  type Scene,
  type Sound,
  type SoundPrefs,
  type SoundStore,
  type Take,
} from './soundStore.js';

const copy = <T>(v: T): T => structuredClone(v);
const byCreated = <T extends { createdAt: number }>(a: T, b: T): number =>
  a.createdAt - b.createdAt;

export class MemorySoundStore implements SoundStore {
  private sounds = new Map<string, Sound>();
  private boards = new Map<string, Board>();
  private scenes = new Map<string, Scene>();
  private prefs = new Map<string, SoundPrefs>();

  getPrefs = async (userId: string) => {
    const p = this.prefs.get(userId);
    return p ? copy(p) : EMPTY_SOUND_PREFS();
  };
  putPrefs = async (userId: string, p: SoundPrefs) => void this.prefs.set(userId, copy(p));

  putSound = async (s: Sound) => void this.sounds.set(s.id, copy(s));
  getSound = async (id: string) => {
    const s = this.sounds.get(id);
    return s ? copy(s) : undefined;
  };
  listSounds = async (ownerId: string | null) =>
    [...this.sounds.values()]
      .filter((s) => s.ownerId === ownerId)
      .sort(byCreated)
      .map(copy);
  deleteSound = async (id: string) => void this.sounds.delete(id);
  getTake = async (takeId: string): Promise<{ take: Take; sound: Sound } | undefined> => {
    for (const sound of this.sounds.values()) {
      const take = sound.takes.find((t) => t.id === takeId);
      if (take) return copy({ take, sound });
    }
    return undefined;
  };

  putBoard = async (b: Board) => void this.boards.set(b.id, copy(b));
  getBoard = async (id: string) => {
    const b = this.boards.get(id);
    return b ? copy(b) : undefined;
  };
  listBoards = async (ownerId: string | null) =>
    [...this.boards.values()]
      .filter((b) => b.ownerId === ownerId)
      .sort(byCreated)
      .map(copy);
  deleteBoard = async (id: string) => void this.boards.delete(id);

  putScene = async (s: Scene) => void this.scenes.set(s.id, copy(s));
  getScene = async (id: string) => {
    const s = this.scenes.get(id);
    return s ? copy(s) : undefined;
  };
  listScenes = async (ownerId: string | null) =>
    [...this.scenes.values()]
      .filter((s) => s.ownerId === ownerId)
      .sort(byCreated)
      .map(copy);
  deleteScene = async (id: string) => void this.scenes.delete(id);
}
