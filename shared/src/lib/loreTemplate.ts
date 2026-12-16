/** One line of the Lore Import template: `- Name (also: other names) (in: parent place): one sentence`. */
export interface TemplateLine {
  name: string;
  aliases: string[];
  parent: string | null;
  gist: string;
}

const LINE = /^-\s+([^():]+?)\s*(?:\(also:\s*([^()]+)\)\s*)?(?:\(in:\s*([^()]+)\)\s*)?:\s+(\S.*)$/;

/** A template line read with no AI, or null when the line is anything else. */
export function parseTemplateLine(line: string): TemplateLine | null {
  const m = LINE.exec(line.trim());
  if (!m) return null;
  return {
    name: m[1]!,
    aliases: (m[2] ?? '')
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean),
    parent: m[3]?.trim() || null,
    gist: m[4]!,
  };
}
