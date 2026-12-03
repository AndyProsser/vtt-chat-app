/**
 * Wraps the first occurrence of `needle` under `root` in a `<mark>` (case-insensitive) and returns it, so a search
 * result can open with its match shown. The text itself is not changed, only wrapped. Null when it is not found.
 */
export function markFirst(root: HTMLElement, needle: string): HTMLElement | null {
  const wanted = needle.trim().toLowerCase();
  if (!wanted) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const at = (node.nodeValue ?? '').toLowerCase().indexOf(wanted);
    if (at < 0) continue;
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + wanted.length);
    const mark = document.createElement('mark');
    mark.className = 'vtt-hit-mark';
    range.surroundContents(mark);
    return mark;
  }
  return null;
}
