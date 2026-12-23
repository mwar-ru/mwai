import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProjectSession } from '../types/mwai';
import {
  buildDemoGitHistory,
  clampGitDescriptionHeight,
  collectUniqueCommitPaths,
  computeSingleLineFitCount,
  extractDiffForFile,
  filterGitHistoryByFile,
  filterSearchableListItems,
  isNotGitRepositoryError,
  MIN_GIT_DESC_HEIGHT_PX,
  MIN_GIT_DIFF_AREA_HEIGHT_PX,
  parseUnifiedDiff,
  stepDropdownActiveIndex,
} from './gitHistory';

test('parseUnifiedDiff extracts files, hunks, line numbers, and stats accurately', () => {
  const raw = [
    'diff --git a/src/app.ts b/src/app.ts',
    'index 1111111..2222222 100644',
    '--- a/src/app.ts',
    '+++ b/src/app.ts',
    '@@ -10,4 +10,5 @@ export function demo() {',
    ' const a = 1;',
    '-const b = 2;',
    '+const b = 3;',
    '+const c = 4;',
    ' return a + b;',
    'diff --git a/README.md b/README.md',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/README.md',
    '@@ -0,0 +1,2 @@',
    '+# Hello',
    '+World',
  ].join('\n');

  const parsed = parseUnifiedDiff(raw);
  assert.equal(parsed.files.length, 2);
  assert.equal(parsed.totalAdditions, 4);
  assert.equal(parsed.totalDeletions, 1);

  const first = parsed.files[0];
  assert.equal(first.path, 'src/app.ts');
  assert.equal(first.additions, 2);
  assert.equal(first.deletions, 1);

  const delLine = first.lines.find((l) => l.kind === 'del');
  const addLine = first.lines.find((l) => l.kind === 'add');
  assert.equal(delLine?.oldLine, 11);
  assert.equal(delLine?.text, 'const b = 2;');
  assert.equal(addLine?.newLine, 11);
  assert.equal(addLine?.text, 'const b = 3;');
});

test('filterGitHistoryByFile and extractDiffForFile narrow commits and diff to one file', () => {
  const commits = buildDemoGitHistory({
    id: 'p1',
    name: 'mwai-demo',
    gitBranch: 'main',
    files: [
      { name: 'App.tsx', path: 'src/App.tsx', kind: 'file' },
      { name: 'util.ts', path: 'src/util.ts', kind: 'file' },
      { name: 'README.md', path: 'README.md', kind: 'file' },
    ],
  } as ProjectSession);

  assert.equal(commits.length, 3);
  const paths = collectUniqueCommitPaths(commits);
  assert.deepEqual(paths, ['README.md', 'src/App.tsx', 'src/util.ts']);

  const forUtil = filterGitHistoryByFile(commits, 'src/util.ts');
  assert.equal(forUtil.length, 2);

  const onlyReadmeDiff = extractDiffForFile(commits[0].diff ?? '', 'README.md');
  assert.ok(onlyReadmeDiff.includes('diff --git a/README.md b/README.md'));
  assert.ok(!onlyReadmeDiff.includes('diff --git a/src/App.tsx b/src/App.tsx'));
});

test('filterSearchableListItems and stepDropdownActiveIndex support case-insensitive search and wrap-around navigation', () => {
  const cmds = [
    { name: '/build', script: 'npm run build' },
    { name: '/test', script: 'npm test' },
    { name: '/lint', script: 'tsc --noEmit' },
  ];
  const filtered = filterSearchableListItems(cmds, 'NPM', (c) => `${c.name} ${c.script}`);
  assert.deepEqual(filtered.map((c) => c.name), ['/build', '/test']);

  assert.equal(stepDropdownActiveIndex(-1, 3, 'ArrowDown'), 0);
  assert.equal(stepDropdownActiveIndex(0, 3, 'ArrowUp'), 2);
  assert.equal(stepDropdownActiveIndex(2, 3, 'ArrowDown'), 0);
  assert.equal(stepDropdownActiveIndex(1, 3, 'Home'), 0);
  assert.equal(stepDropdownActiveIndex(0, 3, 'End'), 2);
  assert.equal(stepDropdownActiveIndex(0, 0, 'ArrowDown'), -1);
});

test('clampGitDescriptionHeight always keeps diff area visible and computeSingleLineFitCount collapses overflow', () => {
  assert.equal(clampGitDescriptionHeight(20, 500), MIN_GIT_DESC_HEIGHT_PX);
  const maxFor500 = clampGitDescriptionHeight(999, 500);
  assert.ok(500 - maxFor500 >= MIN_GIT_DIFF_AREA_HEIGHT_PX);
  assert.ok(maxFor500 <= Math.round(500 * 0.55));

  assert.equal(computeSingleLineFitCount([80, 90, 100], 300, 4, 88), 3);
  assert.equal(computeSingleLineFitCount([80, 90, 100], 270, 4, 88), 2);
  assert.equal(computeSingleLineFitCount([120, 120, 120], 200, 4, 88), 0);
});

test('isNotGitRepositoryError recognizes missing or uninitialized git repositories', () => {
  assert.equal(
    isNotGitRepositoryError(
      new Error("fatal: not a git repository: 'C:\\Other\\AI\\Builds\\GitRepos\\mwPyScrMgr.git'"),
    ),
    true,
  );
  assert.equal(
    isNotGitRepositoryError('fatal: your current branch main does not have any commits yet'),
    true,
  );
  assert.equal(isNotGitRepositoryError('network timeout while fetching remote'), false);
});

