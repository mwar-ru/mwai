import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLineMatchStartMap,
  findLineSearchMatches,
  injectPreviewSearchScript,
} from './textSearch';

test('findLineSearchMatches locates all case-insensitive occurrences with global ordinals', () => {
  const lines = [
    '$ npm run build',
    'Building bundle... build ok',
    'No hits here',
    'BUILD complete',
  ];
  const matches = findLineSearchMatches(lines, 'build');
  assert.equal(matches.length, 4);
  assert.deepEqual(
    matches.map((m) => ({
      g: m.globalIndex,
      l: m.lineIndex,
      occ: m.occurrenceInLine,
      s: m.startIndex,
      e: m.endIndex,
    })),
    [
      { g: 0, l: 0, occ: 0, s: 10, e: 15 },
      { g: 1, l: 1, occ: 0, s: 0, e: 5 },
      { g: 2, l: 1, occ: 1, s: 19, e: 24 },
      { g: 3, l: 3, occ: 0, s: 0, e: 5 },
    ],
  );

  const startMap = buildLineMatchStartMap(matches);
  assert.equal(startMap.get(0), 0);
  assert.equal(startMap.get(1), 1);
  assert.equal(startMap.get(2), undefined);
  assert.equal(startMap.get(3), 3);

  assert.deepEqual(findLineSearchMatches(lines, '   '), []);
  assert.deepEqual(findLineSearchMatches([], 'build'), []);
});

test('injectPreviewSearchScript injects script once before closing body or appends cleanly', () => {
  const full = '<!doctype html><html><body><p>Hello world</p></body></html>';
  const injected = injectPreviewSearchScript(full);
  assert.ok(injected.includes('data-mwai-preview-search-script="1"'));
  assert.ok(injected.includes('mwai-preview-search-result'));
  assert.ok(injected.indexOf('data-mwai-preview-search-script') < injected.indexOf('</body>'));

  // Idempotent on second call
  assert.equal(injectPreviewSearchScript(injected), injected);

  // Fragment without </body>
  const fragment = '<div>Hi</div>';
  assert.ok(injectPreviewSearchScript(fragment).includes('data-mwai-preview-search-script="1"'));
});
