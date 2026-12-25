import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHtmlDemoGenerationPrompt,
  buildSimulatedProjectPreviewHtml,
  collectSampleProjectPaths,
  findExternalHtmlDemoCandidate,
  isBinaryDemoAssetPath,
  isPlaceholderPreviewHtml,
  resolvePolicyForHtmlDemoGeneration,
  resolvePreviewDemoActionMode,
} from './htmlDemo';
import { SEED_PROJECTS } from '../data/seedData';
import type { ProjectFileNode } from '../types/mwai';

test('isPlaceholderPreviewHtml distinguishes built-in starter stubs from real demos', () => {
  assert.equal(isPlaceholderPreviewHtml(''), true);
  assert.equal(isPlaceholderPreviewHtml(null), true);

  // Rust backend default template
  assert.equal(
    isPlaceholderPreviewHtml(
      '<!doctype html><html><body><div class="box"><h1>mwTestProj · Live HTML Preview</h1><p>Локальный сервер раздаёт реальные файлы из папки <code>.mwai_preview/</code>.</p></div></body></html>',
    ),
    true,
  );

  // Seed stub
  assert.equal(isPlaceholderPreviewHtml(SEED_PROJECTS[0].previewHtml), true);
  assert.equal(isPlaceholderPreviewHtml(SEED_PROJECTS[1].previewHtml), true);

  // Custom interactive HTML demo
  const generated = buildSimulatedProjectPreviewHtml({
    projectName: 'mwai',
    branch: 'main',
    filePaths: ['src/App.tsx', 'package.json'],
  });
  assert.equal(isPlaceholderPreviewHtml(generated), false);
  assert.equal(
    isPlaceholderPreviewHtml('<!doctype html><html><body><canvas id="game"></canvas><script>console.log(1)</script></body></html>'),
    false,
  );
});

test('resolvePolicyForHtmlDemoGeneration upgrades read-only policies to build', () => {
  assert.deepEqual(resolvePolicyForHtmlDemoGeneration('plan'), {
    nextPolicy: 'build',
    switched: true,
  });
  assert.deepEqual(resolvePolicyForHtmlDemoGeneration('watch'), {
    nextPolicy: 'build',
    switched: true,
  });
  assert.deepEqual(resolvePolicyForHtmlDemoGeneration('auto'), {
    nextPolicy: 'auto',
    switched: false,
  });
  assert.deepEqual(resolvePolicyForHtmlDemoGeneration('build'), {
    nextPolicy: 'build',
    switched: false,
  });
});

test('buildHtmlDemoGenerationPrompt strictly targets .mwai_preview/index.html and avoids separate demo folder/commits', () => {
  const samplePaths = collectSampleProjectPaths(SEED_PROJECTS[0].files, 6);
  assert.ok(samplePaths.length > 0);

  const createPrompt = buildHtmlDemoGenerationPrompt({
    projectName: 'mwTestProj',
    rootPath: 'C:\\Projects\\mwTestProj',
    hasExistingDemo: false,
    samplePaths,
  });
  assert.match(createPrompt, /^Создай интерактивное HTML-демо/);
  assert.match(createPrompt, /\.mwai_preview\/index\.html/);
  assert.match(createPrompt, /НЕ создавай отдельные папки вроде `demo\/`/);
  assert.match(createPrompt, /НЕ делай git commit/);

  const updatePrompt = buildHtmlDemoGenerationPrompt({
    projectName: 'mwTestProj',
    hasExistingDemo: true,
    samplePaths,
  });
  assert.match(updatePrompt, /^Обнови и улучши интерактивное HTML-демо/);
});

test('findExternalHtmlDemoCandidate locates stray demo folder & assets while ignoring src and .mwai_preview', () => {
  const files: ProjectFileNode[] = [
    {
      name: '.mwai_preview',
      path: '.mwai_preview',
      kind: 'dir',
      children: [{ name: 'index.html', path: '.mwai_preview/index.html', kind: 'file' }],
    },
    {
      name: 'src',
      path: 'src',
      kind: 'dir',
      children: [{ name: 'index.html', path: 'src/index.html', kind: 'file' }],
    },
    {
      name: 'demo',
      path: 'demo',
      kind: 'dir',
      children: [
        { name: 'index.html', path: 'demo/index.html', kind: 'file' },
        { name: 'style.css', path: 'demo/style.css', kind: 'file' },
        { name: 'logo.png', path: 'demo/logo.png', kind: 'file' },
      ],
    },
  ];

  const found = findExternalHtmlDemoCandidate(files);
  assert.ok(found);
  assert.equal(found.entryPath, 'demo/index.html');
  assert.equal(found.sourceDir, 'demo');
  assert.deepEqual(found.filesToTransfer, [
    { from: 'demo/index.html', to: '.mwai_preview/index.html', isBinary: false },
    { from: 'demo/logo.png', to: '.mwai_preview/logo.png', isBinary: true },
    { from: 'demo/style.css', to: '.mwai_preview/style.css', isBinary: false },
  ]);
  assert.equal(isBinaryDemoAssetPath('demo/sound.wav'), true);
  assert.equal(isBinaryDemoAssetPath('demo/app.js'), false);

  assert.equal(
    resolvePreviewDemoActionMode({ isDemoPlaceholder: true, externalDemo: found }),
    'migrate',
  );
  assert.equal(
    resolvePreviewDemoActionMode({ isDemoPlaceholder: false, externalDemo: found }),
    'update',
  );
  assert.equal(
    resolvePreviewDemoActionMode({ isDemoPlaceholder: true, externalDemo: null }),
    'create',
  );

  const migratePrompt = buildHtmlDemoGenerationPrompt({
    projectName: 'mwTestProj',
    hasExistingDemo: false,
    externalDemo: found,
  });
  assert.match(migratePrompt, /^Перенеси уже готовое HTML-демо/);
  assert.match(migratePrompt, /demo\/index\.html/);
  assert.match(migratePrompt, /НЕ переписывая его с нуля/);
});

test('findExternalHtmlDemoCandidate ignores normal project files when no demo folder or demo.html exists', () => {
  const onlyAppHtml: ProjectFileNode[] = [
    { name: 'index.html', path: 'index.html', kind: 'file' },
    { name: 'README.md', path: 'README.md', kind: 'file' },
  ];
  assert.equal(findExternalHtmlDemoCandidate(onlyAppHtml), null);

  const rootDemo: ProjectFileNode[] = [
    { name: 'demo.html', path: 'demo.html', kind: 'file' },
  ];
  const candidate = findExternalHtmlDemoCandidate(rootDemo);
  assert.ok(candidate);
  assert.equal(candidate.entryPath, 'demo.html');
  assert.equal(candidate.sourceDir, null);
  assert.deepEqual(candidate.filesToTransfer, [
    { from: 'demo.html', to: '.mwai_preview/index.html', isBinary: false },
  ]);
});
