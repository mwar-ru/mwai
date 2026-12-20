import test from 'node:test';
import assert from 'node:assert/strict';
import { parseChangelogSections } from './patchNotes';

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
