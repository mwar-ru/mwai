import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterMissedReleases,
  mergeReleaseHistory,
  parseChangelogMarkdownSections,
  parseChangelogSections,
  type ReleaseHistoryItem,
} from './patchNotes';

test('parseChangelogSections extracts version, date, and bullet items', () => {
  const md = `# Changelog

## [0.1.8] - 2026-12-20

### Добавлено
- Patch Notes видны всегда.
- Добавлен файловый движок.

## [0.1.7] - 2026-12-20

### Исправлено
- Исправлены ошибки Tauri.
`;

  const parsed = parseChangelogSections(md);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].version, '0.1.8');
  assert.equal(parsed[0].date, '2026-12-20');
  assert.deepEqual(parsed[0].highlights, [
    'Patch Notes видны всегда.',
    'Добавлен файловый движок.',
  ]);
  assert.equal(parsed[1].version, '0.1.7');
  assert.deepEqual(parsed[1].highlights, ['Исправлены ошибки Tauri.']);
});

test('parseChangelogMarkdownSections preserves full markdown body and sorts descending', () => {
  const md = `# Changelog

## [0.1.7] - 2026-12-19

### Исправлено
- Исправлена работа \`rustls\`.

## [0.1.9] - 2026-12-20

### Добавлено
- Полный экран для **Patch Notes**.
`;

  const parsed = parseChangelogMarkdownSections(md);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].version, '0.1.9');
  assert.equal(parsed[0].tag, 'v0.1.9');
  assert.equal(parsed[0].source, 'changelog');
  assert.ok(parsed[0].body.includes('### Добавлено'));
  assert.ok(parsed[0].body.includes('**Patch Notes**'));
  assert.equal(parsed[1].version, '0.1.7');
});

test('mergeReleaseHistory deduplicates by semver and prefers non-empty GitHub body', () => {
  const changelog = `
## [0.1.9] - 2026-12-20
### Добавлено
- Локальное описание 0.1.9

## [0.1.8] - 2026-12-20
### Добавлено
- Локальное описание 0.1.8
`;
  const live: ReleaseHistoryItem[] = [
    {
      version: '0.1.9',
      tag: 'v0.1.9',
      name: 'mwai v0.1.9 (GitHub)',
      published_at: '2026-12-20T12:00:00Z',
      body: '### GitHub Release\n- Актуальное описание из GitHub.',
      html_url: 'https://github.com/mwar-ru/mwai/releases/tag/v0.1.9',
      source: 'github',
    },
    {
      version: '0.1.8',
      tag: 'v0.1.8',
      name: 'mwai v0.1.8',
      published_at: '2026-12-20T10:00:00Z',
      body: '',
      html_url: 'https://github.com/mwar-ru/mwai/releases/tag/v0.1.8',
      source: 'github',
    },
    {
      version: '0.1.10',
      tag: 'v0.1.10',
      name: 'mwai v0.1.10',
      published_at: '2026-12-21T10:00:00Z',
      body: '### Hotfix\n- Новый релиз.',
      html_url: 'https://github.com/mwar-ru/mwai/releases/tag/v0.1.10',
      source: 'github',
    },
  ];

  const merged = mergeReleaseHistory(live, changelog);
  assert.equal(merged.length, 3);
  assert.deepEqual(
    merged.map((r) => r.version),
    ['0.1.10', '0.1.9', '0.1.8'],
  );
  assert.equal(merged[1].source, 'github');
  assert.ok(merged[1].body.includes('Актуальное описание из GitHub'));
  assert.ok(merged[2].body.includes('Локальное описание 0.1.8'));
  assert.equal(merged[2].html_url, 'https://github.com/mwar-ru/mwai/releases/tag/v0.1.8');
});

test('filterMissedReleases returns strictly (fromVersion, toVersion] descending', () => {
  const all: ReleaseHistoryItem[] = [
    { version: '0.1.10', tag: 'v0.1.10', name: '', published_at: '', body: '', html_url: '', source: 'github' },
    { version: '0.1.9', tag: 'v0.1.9', name: '', published_at: '', body: '', html_url: '', source: 'changelog' },
    { version: '0.1.8', tag: 'v0.1.8', name: '', published_at: '', body: '', html_url: '', source: 'changelog' },
    { version: '0.1.7', tag: 'v0.1.7', name: '', published_at: '', body: '', html_url: '', source: 'changelog' },
    { version: '0.1.6', tag: 'v0.1.6', name: '', published_at: '', body: '', html_url: '', source: 'changelog' },
  ];

  const missed = filterMissedReleases(all, '0.1.6', '0.1.9');
  assert.deepEqual(
    missed.map((r) => r.version),
    ['0.1.9', '0.1.8', '0.1.7'],
  );

  assert.deepEqual(filterMissedReleases(all, '0.1.9', '0.1.9'), []);
  assert.deepEqual(filterMissedReleases(all, '0.1.10', '0.1.9'), []);
});
