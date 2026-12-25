export type Ask = (prompt: string) => Promise<string>;

/**
 * One call, tried twice. A small model now and then loops and Ollama aborts the answer; asked again it usually answers.
 * A model that is really down fails both times, and that is the job queue's to retry later.
 */
export async function askTwice(ask: Ask, prompt: string): Promise<string> {
  try {
    return await ask(prompt);
  } catch {
    return ask(prompt);
  }
}
