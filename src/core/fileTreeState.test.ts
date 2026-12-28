import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  collectAllDirPaths,
  createDefaultProjectFileTreeState,
  findFileNodeByPath,
  loadProjectFileTreeState,
  saveProjectFileTreeState,
  toggleExpandedDirPath,
} from './fileTreeState';
import type { ProjectFileNode } from '../types/mwai';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe('fileTreeState persistence', () => {
  it('defaults to all directories collapsed (root contents only) and no selected file', () => {
    const storage = createMemoryStorage();
    const state = loadProjectFileTreeState('proj-1', storage);
    assert.deepEqual(state, createDefaultProjectFileTreeState());
    assert.deepEqual(state.expandedDirs, []);
    assert.equal(state.selectedFilePath, null);
  });

  it('persists expanded folders and selected file independently per project', () => {
    const storage = createMemoryStorage();

    let dirsA = toggleExpandedDirPath([], 'src');
    dirsA = toggleExpandedDirPath(dirsA, 'src/components');
    saveProjectFileTreeState(
      'proj-a',
      { expandedDirs: dirsA, selectedFilePath: 'src/App.tsx' },
      storage,
    );

    saveProjectFileTreeState(
      'proj-b',
      { expandedDirs: ['docs'], selectedFilePath: 'README.md' },
      storage,
    );

    const loadedA = loadProjectFileTreeState('proj-a', storage);
    assert.deepEqual(loadedA.expandedDirs, ['src', 'src/components']);
    assert.equal(loadedA.selectedFilePath, 'src/App.tsx');

    const loadedB = loadProjectFileTreeState('proj-b', storage);
    assert.deepEqual(loadedB.expandedDirs, ['docs']);
    assert.equal(loadedB.selectedFilePath, 'README.md');

    // Collapsing an expanded directory removes it cleanly
    const collapsed = toggleExpandedDirPath(loadedA.expandedDirs, 'src/components');
    assert.deepEqual(collapsed, ['src']);
  });

  it('locates nested files by normalized path for restoring selection', () => {
    const tree: ProjectFileNode[] = [
      {
        name: 'src',
        path: 'src',
        kind: 'dir',
        children: [
          { name: 'App.tsx', path: 'src/App.tsx', kind: 'file', language: 'tsx' },
        ],
      },
      { name: 'package.json', path: 'package.json', kind: 'file', language: 'json' },
    ];
    assert.equal(findFileNodeByPath(tree, 'src/App.tsx')?.name, 'App.tsx');
    assert.equal(findFileNodeByPath(tree, 'src\\App.tsx')?.name, 'App.tsx');
    assert.equal(findFileNodeByPath(tree, 'missing.ts'), null);
  });

  it('collects all nested directory paths recursively for expand-all', () => {
    const tree: ProjectFileNode[] = [
      {
        name: 'src',
        path: 'src',
        kind: 'dir',
        children: [
          {
            name: 'components',
            path: 'src\\components',
            kind: 'dir',
            children: [
              { name: 'TopBar.tsx', path: 'src/components/TopBar.tsx', kind: 'file', language: 'tsx' },
            ],
          },
          { name: 'App.tsx', path: 'src/App.tsx', kind: 'file', language: 'tsx' },
        ],
      },
      {
        name: 'docs',
        path: '/docs/',
        kind: 'dir',
        children: [],
      },
      { name: 'README.md', path: 'README.md', kind: 'file', language: 'markdown' },
    ];
    assert.deepEqual(collectAllDirPaths(tree), ['src', 'src/components', 'docs']);
    assert.deepEqual(collectAllDirPaths([]), []);
  });
});
