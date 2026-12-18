const FENCE = /^\s*(```|~~~)/;
const fences = (text: string): number => text.split('\n').filter((l) => FENCE.test(l)).length;

/**
 * A stretch cut out of a document with its code fences made whole. A handout cut from the middle of a fenced block (a
 * hand-drawn map, say) would keep the closing fence and lose the opening one, and everything after it would render as
 * code. If the cut starts inside a fence it gets the fence back; if it ends inside one it is closed.
 */
export function wholeFences(before: string, body: string): string {
  const inside = fences(before) % 2 === 1;
  let out = inside ? `\`\`\`\n${body}` : body;
  if (fences(out) % 2 === 1) out = `${out}\n\`\`\``;
  return out;
}
