import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProjectFileNode } from '../types/mwai';
import {
  appendManualFileOp,
  applyTreeCopy,
  applyTreeCreateDir,
  applyTreeCreateFile,
  applyTreeDelete,
  applyTreeRenameOrMove,
  collectAllTreePaths,
  computeUniqueCopyPath,
  flattenVisibleTreePaths,
  formatManualFileOpsContext,
  isDescendantOrSamePath,
  validateEntryName,
  validateRelativeCreationPath,
} from './manualFileOps';

const SAMPLE_TREE: ProjectFileNode[] = [
  {
    path: 'src',
    name: 'src',
    kind: 'dir',
    children: [
      { path: 'src/index.ts', name: 'index.ts', kind: 'file', content: 'export {};' },
      {
        path: 'src/utils',
        name: 'utils',
        kind: 'dir',
        children: [
          { path: 'src/utils/math.ts', name: 'math.ts', kind: 'file', content: 'export const add = 1;' },
        ],
      },
    ],
  },
  { path: 'README.md', name: 'README.md', kind: 'file', content: '# Hi' },
];

test('validateEntryName and validateRelativeCreationPath enforce safe names with manual extensions', () => {
  assert.deepEqual(validateEntryName('notes.txt'), { ok: true, name: 'notes.txt' });
  assert.deepEqual(validateEntryName('.env'), { ok: true, name: '.env' });
  assert.deepEqual(validateEntryName('config.local.json'), { ok: true, name: 'config.local.json' });
  assert.equal(validateEntryName('').ok, false);
  assert.equal(validateEntryName('.git').ok, false);
  assert.equal(validateEntryName('a/b.txt').ok, false);
  assert.equal(validateEntryName('bad:name.txt').ok, false);
  assert.equal(validateEntryName('..').ok, false);

  assert.deepEqual(validateRelativeCreationPath('docs/notes.md'), {
    ok: true,
    path: 'docs/notes.md',
  });
  assert.equal(validateRelativeCreationPath('docs/.git/config').ok, false);
});

test('computeUniqueCopyPath and isDescendantOrSamePath handle collisions and self-nesting', () => {
  const existing = collectAllTreePaths(SAMPLE_TREE);
  assert.equal(computeUniqueCopyPath('src', 'index.ts', 'file', existing), 'src/index (копия).ts');
  existing.add('src/index (копия).ts');
  assert.equal(computeUniqueCopyPath('src', 'index.ts', 'file', existing), 'src/index (копия 2).ts');
  assert.equal(computeUniqueCopyPath('', 'src', 'dir', existing), 'src (копия)');
  assert.equal(computeUniqueCopyPath('src', 'README.md', 'file', existing), 'src/README.md');

  assert.equal(isDescendantOrSamePath('src', 'src'), true);
  assert.equal(isDescendantOrSamePath('src', 'src/utils'), true);
  assert.equal(isDescendantOrSamePath('src', 'src2/file.ts'), false);
});

test('in-memory tree helpers create, copy, rename/move, delete, and flatten nodes cleanly', () => {
  let tree = applyTreeCreateFile(SAMPLE_TREE, 'docs/notes.txt', 'hello');
  tree = applyTreeCreateDir(tree, 'assets');
  assert.ok(collectAllTreePaths(tree).has('docs/notes.txt'));
  assert.ok(collectAllTreePaths(tree).has('assets'));

  // Copy directory recursively into assets
  tree = applyTreeCopy(tree, 'src/utils', 'assets/utils');
  assert.ok(collectAllTreePaths(tree).has('assets/utils/math.ts'));
  assert.ok(collectAllTreePaths(tree).has('src/utils/math.ts'));

  // Reject copying folder into itself
  const unchanged = applyTreeCopy(tree, 'src', 'src/utils/src');
  assert.equal(collectAllTreePaths(unchanged).has('src/utils/src'), false);

  // Move / rename directory and confirm children follow
  tree = applyTreeRenameOrMove(tree, 'docs/notes.txt', 'assets/renamed.md');
  assert.equal(collectAllTreePaths(tree).has('docs/notes.txt'), false);
  assert.ok(collectAllTreePaths(tree).has('assets/renamed.md'));

  // Flatten visible paths respects expanded directories
  const collapsed = flattenVisibleTreePaths(tree, new Set());
  assert.equal(collapsed.some((n) => n.path === 'src/index.ts'), false);
  const expanded = flattenVisibleTreePaths(tree, new Set(['src']));
  assert.equal(expanded.some((n) => n.path === 'src/index.ts'), true);

  // Delete directory
  tree = applyTreeDelete(tree, 'assets');
  assert.equal(collectAllTreePaths(tree).has('assets'), false);
  assert.equal(collectAllTreePaths(tree).has('assets/utils/math.ts'), false);
});

test('manual file operation log formats clear Russian context block and caps history', () => {
  let ops = appendManualFileOp([], {
    kind: 'create_file',
    path: 'docs/plan.txt',
    itemKind: 'file',
    timestamp: '10:00',
  });
  ops = appendManualFileOp(ops, {
    kind: 'move',
    path: 'docs/plan.txt',
    targetPath: 'src/plan.txt',
    itemKind: 'file',
    timestamp: '10:01',
  });
  ops = appendManualFileOp(ops, {
    kind: 'delete_dir',
    path: 'old_tmp',
    itemKind: 'dir',
    timestamp: '10:02',
  });

  const block = formatManualFileOpsContext(ops);
  assert.match(block, /РУЧНЫЕ ИЗМЕНЕНИЯ ПОЛЬЗОВАТЕЛЯ/);
  assert.match(block, /Создан файл: `docs\/plan\.txt`/);
  assert.match(block, /Перемещён файл: `docs\/plan\.txt` → `src\/plan\.txt`/);
  assert.match(block, /Удалена папка: `old_tmp`/);
  assert.equal(formatManualFileOpsContext([]), '');

  // History cap prevents unbounded growth
  let many = ops;
  for (let i = 0; i < 60; i++) {
    many = appendManualFileOp(many, {
      kind: 'create_file',
      path: `f${i}.txt`,
      itemKind: 'file',
      timestamp: '10:05',
    });
  }
  assert.equal(many.length, 40);
});
