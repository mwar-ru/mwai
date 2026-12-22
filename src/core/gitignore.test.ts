import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterProjectTreeByGitignore,
  isPathGitignored,
  parseGitignoreRules,
  prioritizeProjectFilesSummary,
} from './gitignore';
import type { ProjectFileNode } from '../types/mwai';

test('parseGitignoreRules and isPathGitignored handle dirs, globs, anchored paths, and negation', () => {
  const rules = parseGitignoreRules([
    '# comment',
    '.mwai_preview/',
    '*.log',
    '/build',
    '!important.log',
    'src/generated/**',
  ].join('\n'));

  assert.equal(isPathGitignored('.mwai_preview', rules, true), true);
  assert.equal(isPathGitignored('.mwai_preview/index.html', rules, false), true);
  assert.equal(isPathGitignored('app.log', rules, false), true);
  assert.equal(isPathGitignored('logs/app.log', rules, false), true);
  assert.equal(isPathGitignored('important.log', rules, false), false);
  assert.equal(isPathGitignored('build/out.js', rules, false), true);
  assert.equal(isPathGitignored('src/build/helper.ts', rules, false), false);
  assert.equal(isPathGitignored('src/generated/types.ts', rules, false), true);
  assert.equal(isPathGitignored('src/App.tsx', rules, false), false);
  assert.equal(isPathGitignored('node_modules/react/index.js', rules, false), true);
});

test('filterProjectTreeByGitignore hides ignored items by default and keeps them when toggled on', () => {
  const rules = parseGitignoreRules('.mwai_preview/\n*.log\n');
  const tree: ProjectFileNode[] = [
    { path: '.gitignore', name: '.gitignore', kind: 'file', content: '.mwai_preview/\n*.log\n' },
    { path: '.mwai_preview', name: '.mwai_preview', kind: 'dir', children: [] },
    { path: 'debug.log', name: 'debug.log', kind: 'file' },
    {
      path: 'src',
      name: 'src',
      kind: 'dir',
      children: [
        { path: 'src/App.tsx', name: 'App.tsx', kind: 'file' },
        { path: 'src/trace.log', name: 'trace.log', kind: 'file' },
      ],
    },
  ];

  const hidden = filterProjectTreeByGitignore(tree, rules, false);
  assert.deepEqual(
    hidden.map((n) => n.name),
    ['.gitignore', 'src'],
  );
  assert.deepEqual(
    hidden[1].children?.map((n) => n.name),
    ['App.tsx'],
  );

  const shown = filterProjectTreeByGitignore(tree, rules, true);
  assert.equal(shown.length, 4);
});

test('prioritizeProjectFilesSummary skips ignored files and ranks root configs and source files first', () => {
  const rules = parseGitignoreRules('*.log\ndist/\n');
  const sorted = prioritizeProjectFilesSummary(
    [
      'assets/icons/deep/logo.png',
      'debug.log',
      'dist/bundle.js',
      'src/App.tsx',
      'package.json',
      'src-tauri/Cargo.toml',
      'AGENTS.md',
    ],
    rules,
    5,
  );
  assert.equal(sorted.includes('debug.log'), false);
  assert.equal(sorted.includes('dist/bundle.js'), false);
  assert.equal(sorted[0], 'AGENTS.md');
  assert.equal(sorted.includes('package.json'), true);
  assert.equal(sorted.includes('src/App.tsx'), true);
  assert.equal(sorted.length, 5);
});
