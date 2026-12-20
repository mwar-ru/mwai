import { compareSemver } from './updater';

export interface PatchNoteRelease {
  version: string;
  date: string;
  highlights: string[];
}

export interface ReleaseHistoryItem {
  version: string;
  tag: string;
  name: string;
  published_at: string;
  body: string;
  html_url: string;
  source: 'github' | 'changelog';
}

export function normalizeVersionKey(raw: string): string {
  return raw.trim().replace(/^[vV]+/, '');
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

export function parseChangelogMarkdownSections(rawMarkdown: string): ReleaseHistoryItem[] {
  const lines = rawMarkdown.replace(/\r\n/g, '\n').split('\n');
  const releases: ReleaseHistoryItem[] = [];
  let current: { version: string; date: string; bodyLines: string[] } | null = null;

  const flush = () => {
    if (!current) return;
    const version = normalizeVersionKey(current.version);
    const body = current.bodyLines.join('\n').trim();
    releases.push({
      version,
      tag: `v${version}`,
      name: `mwai v${version}`,
      published_at: current.date.trim(),
      body,
      html_url: '',
      source: 'changelog',
    });
  };

  for (const line of lines) {
    const headingMatch = /^##\s+\[?([0-9]+\.[0-9]+\.[0-9]+[^\]]*)\]?(?:\s*-\s*(.+))?$/.exec(
      line.trim(),
    );
    if (headingMatch) {
      flush();
      current = {
        version: headingMatch[1].trim(),
        date: (headingMatch[2] ?? '').trim(),
        bodyLines: [],
      };
      continue;
    }

    if (current) {
      current.bodyLines.push(line);
    }
  }

  flush();
  return releases.sort((a, b) => compareSemver(b.version, a.version));
}

export function mergeReleaseHistory(
  live: ReleaseHistoryItem[],
  changelogRaw: string,
): ReleaseHistoryItem[] {
  const bundled = parseChangelogMarkdownSections(changelogRaw);
  const byVersion = new Map<string, ReleaseHistoryItem>();

  for (const item of bundled) {
    const key = normalizeVersionKey(item.version);
    if (!key) continue;
    byVersion.set(key, { ...item, version: key, tag: item.tag || `v${key}` });
  }

  for (const item of live) {
    const key = normalizeVersionKey(item.version || item.tag);
    if (!key) continue;
    const existing = byVersion.get(key);
    const trimmedBody = (item.body ?? '').trim();
    byVersion.set(key, {
      version: key,
      tag: item.tag || `v${key}`,
      name: item.name?.trim() || existing?.name || `mwai v${key}`,
      published_at: item.published_at?.trim() || existing?.published_at || '',
      body: trimmedBody || existing?.body || '',
      html_url: item.html_url || existing?.html_url || '',
      source: trimmedBody ? 'github' : existing?.source ?? 'github',
    });
  }

  return Array.from(byVersion.values()).sort((a, b) => compareSemver(b.version, a.version));
}

export function filterMissedReleases(
  all: ReleaseHistoryItem[],
  fromVersion: string,
  toVersion: string,
): ReleaseHistoryItem[] {
  const from = normalizeVersionKey(fromVersion);
  const to = normalizeVersionKey(toVersion);
  if (!from || !to) return [];
  if (compareSemver(to, from) <= 0) return [];

  return all
    .filter((rel) => {
      const v = normalizeVersionKey(rel.version);
      if (!v) return false;
      return compareSemver(v, from) === 1 && compareSemver(v, to) <= 0;
    })
    .sort((a, b) => compareSemver(b.version, a.version));
}
