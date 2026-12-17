import { shownState, type LocalAiStatus, type LocalModelStatus } from '@vtt-chat-app/ai';
import { isOwnNetworkHost, type AiSettings } from '@vtt-chat-app/shared';

/** One AI service as the public status page shows it: where it runs and whether it answers. No addresses or models. */
export interface AiComponentView {
  where: 'server' | 'network' | 'offsite' | 'cloud';
  state: 'up' | 'down' | 'downloading' | 'unknown';
  percent?: number;
}

export interface AiView {
  transcription: AiComponentView;
  summaries: AiComponentView;
  /** Whether work falls back to this server when a remote backend does not answer. */
  fallback: boolean;
}

export interface AiStatusDeps {
  settings: () => Promise<AiSettings>;
  /** What the records worker last reported about the models on this server. */
  localAi: () => Promise<LocalAiStatus | null>;
  /** Whether anything answers at a remote backend's address. */
  reachable?: (url: string) => Promise<boolean>;
  now?: () => number;
}

/** The page is public, so a visitor must not be able to make this server poke the operator's GPU box at will. */
const CACHE_MS = 60_000;
const PROBE_TIMEOUT_MS = 3000;

/** A reply of any kind short of a server error counts: a 401 or a 404 is still a machine that is awake. */
async function answers(url: string): Promise<boolean> {
  try {
    const response = await fetch(`${url.replace(/\/+$/, '')}/v1/models`, {
      redirect: 'manual',
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    void response.body?.cancel();
    return response.status < 500;
  } catch {
    return false;
  }
}

function local(model: LocalModelStatus | null, reportedAt: number, now: number): AiComponentView {
  switch (shownState(model, reportedAt, now)) {
    case 'ready':
      return { where: 'server', state: 'up' };
    case 'downloading':
      return { where: 'server', state: 'downloading', percent: model?.percent ?? 0 };
    case null:
      return { where: 'server', state: 'unknown' };
    default:
      return { where: 'server', state: 'down' };
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

export function createAiStatus(deps: AiStatusDeps): () => Promise<AiView> {
  const reachable = deps.reachable ?? answers;
  const clock = deps.now ?? Date.now;
  let cached: { at: number; view: Promise<AiView> } | undefined;

  async function build(): Promise<AiView> {
    const [ai, reported] = await Promise.all([deps.settings(), deps.localAi().catch(() => null)]);
    const component = async (
      backend: { kind: string; url: string | null },
      model: LocalModelStatus | null,
    ): Promise<AiComponentView> => {
      if (backend.kind === 'claude' || backend.kind === 'openai')
        return { where: 'cloud', state: 'unknown' };
      if (backend.kind !== 'remote' || backend.url === null)
        return local(model, reported?.at ?? 0, clock());
      return {
        where: isOwnNetworkHost(hostOf(backend.url)) ? 'network' : 'offsite',
        state: (await reachable(backend.url)) ? 'up' : 'down',
      };
    };
    const [transcription, summaries] = await Promise.all([
      component(ai.transcription, reported?.whisper ?? null),
      component(ai.llm, reported?.llm ?? null),
    ]);
    return { transcription, summaries, fallback: ai.fallback.enabled };
  }

  return () => {
    const now = clock();
    if (!cached || now - cached.at >= CACHE_MS) {
      const entry = { at: now, view: build() };
      entry.view.catch(() => {
        if (cached === entry) cached = undefined;
      });
      cached = entry;
    }
    return cached.view;
  };
}
