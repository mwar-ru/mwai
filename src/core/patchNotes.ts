export interface PatchNoteRelease {
  version: string;
  date: string;
  highlights: string[];
}

export function parseChangelogSections(rawMarkdown: string): PatchNoteRelease[] {
  const lines = rawMarkdown.replace(/\r\n/g, '\n').split('\n');
  const releases: PatchNoteRelease[] = [];
  let current: PatchNoteRelease | null = null;

  for (const line of lines) {
    const headingMatch = /^##\s+\[?([0-9]+\.[0-9]+\.[0-9]+[^\]]*)\]?(?:\s*-\s*(.+))?$/.exec(
      line.trim(),
    );
    if (headingMatch) {
      if (current) releases.push(current);
      current = {
        version: headingMatch[1].trim(),
        date: (headingMatch[2] ?? '').trim(),
        highlights: [],
      };
      continue;
    }

    if (current && line.trim().startsWith('- ')) {
      const text = line.trim().slice(2).trim();
      if (text) current.highlights.push(text);
    }
  }

  if (current) releases.push(current);
  return releases;
}
