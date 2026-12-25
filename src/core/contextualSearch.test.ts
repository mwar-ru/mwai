import test from 'node:test';
import assert from 'node:assert/strict';
import type { ChatSession, ProjectFileNode, ProjectSession } from '../types/mwai';
import {
  filterChatsByQuery,
  filterProjectFileTree,
  filterProjectsByQuery,
  getSearchZoneLabel,
  resolveContextualSearchZone,
} from './contextualSearch';

test('resolveContextualSearchZone prioritizes mobile drawer, focused element, last zone, then feed', () => {
  assert.equal(
    resolveContextualSearchZone({
      sidebarMobileOpen: true,
      filesVisible: true,
      sidebarVisible: true,
      activeElementZone: 'files',
      lastPointerZone: 'feed',
    }),
    'sidebar',
  );

  assert.equal(
    resolveContextualSearchZone({
      sidebarMobileOpen: false,
      filesVisible: true,
      sidebarVisible: true,
      activeElementZone: 'files',
      lastPointerZone: 'sidebar',
    }),
    'files',
  );

  // Hidden files panel falls back gracefully to feed
  assert.equal(
    resolveContextualSearchZone({
      sidebarMobileOpen: false,
      filesVisible: false,
      sidebarVisible: true,
      activeElementZone: null,
      lastPointerZone: 'files',
    }),
    'feed',
  );

  assert.equal(
    resolveContextualSearchZone({
      sidebarMobileOpen: false,
      filesVisible: true,
      sidebarVisible: true,
      activeElementZone: null,
      lastPointerZone: 'sidebar',
    }),
    'sidebar',
  );

  assert.equal(getSearchZoneLabel('files', true), 'Поиск по файлам (Ctrl+F)');
  assert.equal(getSearchZoneLabel('terminal', true), 'Поиск по терминалу (Ctrl+F)');
  assert.equal(getSearchZoneLabel('preview', false), 'Поиск по HTML-демо');
  assert.equal(getSearchZoneLabel('git', true), 'Поиск по истории Git (Ctrl+F)');
  assert.equal(getSearchZoneLabel('sidebar', false), 'Поиск по чатам и проектам');

  assert.equal(
    resolveContextualSearchZone({
      sidebarMobileOpen: false,
      filesVisible: true,
      terminalVisible: true,
      previewVisible: true,
      sidebarVisible: true,
      activeElementZone: 'terminal',
      lastPointerZone: 'feed',
    }),
    'terminal',
  );
  assert.equal(
    resolveContextualSearchZone({
      sidebarMobileOpen: false,
      filesVisible: true,
      terminalVisible: false,
      previewVisible: true,
      gitVisible: true,
      sidebarVisible: true,
      activeElementZone: null,
      lastPointerZone: 'git',
    }),
    'git',
  );
  assert.equal(
    resolveContextualSearchZone({
      sidebarMobileOpen: false,
      filesVisible: true,
      terminalVisible: false,
      previewVisible: true,
      sidebarVisible: true,
      activeElementZone: null,
      lastPointerZone: 'preview',
    }),
    'preview',
  );

  // Clicking non-focusable area in pinned sidebar while composer/feed retains focus still routes Ctrl+F to sidebar
  assert.equal(
    resolveContextualSearchZone({
      sidebarMobileOpen: false,
      filesVisible: true,
      sidebarVisible: true,
      activeElementZone: 'feed',
      lastPointerZone: 'sidebar',
      pointerNewerThanFocus: true,
    }),
    'sidebar',
  );
});

test('filterProjectFileTree filters by name/path while retaining matching parent directories', () => {
  const tree: ProjectFileNode[] = [
    {
      name: 'src',
      path: 'src',
      kind: 'dir',
      children: [
        {
          name: 'core',
          path: 'src/core',
          kind: 'dir',
          children: [
            { name: 'parser.ts', path: 'src/core/parser.ts', kind: 'file' },
            { name: 'gitignore.ts', path: 'src/core/gitignore.ts', kind: 'file' },
          ],
        },
        { name: 'App.tsx', path: 'src/App.tsx', kind: 'file' },
      ],
    },
    { name: 'README.md', path: 'README.md', kind: 'file' },
  ];

  const byFile = filterProjectFileTree(tree, 'parser');
  assert.equal(byFile.matchCount, 1);
  assert.equal(byFile.nodes.length, 1);
  assert.equal(byFile.nodes[0].name, 'src');
  assert.equal(byFile.nodes[0].children?.[0].name, 'core');
  assert.equal(byFile.nodes[0].children?.[0].children?.length, 1);
  assert.equal(byFile.nodes[0].children?.[0].children?.[0].name, 'parser.ts');

  const byDir = filterProjectFileTree(tree, 'src/core');
  assert.ok(byDir.matchCount >= 2);

  const empty = filterProjectFileTree(tree, 'nonexistent');
  assert.equal(empty.matchCount, 0);
  assert.equal(empty.nodes.length, 0);

  const cleared = filterProjectFileTree(tree, '   ');
  assert.equal(cleared.nodes, tree);
});

test('filterChatsByQuery and filterProjectsByQuery match titles, prompts, branches, and paths', () => {
  const chats = [
    { id: 'c1', title: 'Архитектура Tauri', systemPrompt: 'Rust expert' },
    { id: 'c2', title: 'Рецепт кофе', systemPrompt: '' },
  ] as ChatSession[];
  assert.deepEqual(
    filterChatsByQuery(chats, 'rust').map((c) => c.id),
    ['c1'],
  );
  assert.deepEqual(
    filterChatsByQuery(chats, 'кофе').map((c) => c.id),
    ['c2'],
  );

  const projects = [
    { id: 'p1', name: 'mwai', gitBranch: 'main', rootPath: '/repo/mwai', remoteRepo: 'mwar-ru/mwai' },
    { id: 'p2', name: 'docs-tool', gitBranch: 'dev', rootPath: '/repo/docs', remoteRepo: 'org/docs' },
  ] as ProjectSession[];
  assert.deepEqual(
    filterProjectsByQuery(projects, 'dev').map((p) => p.id),
    ['p2'],
  );
  assert.deepEqual(
    filterProjectsByQuery(projects, 'mwar-ru').map((p) => p.id),
    ['p1'],
  );
});
