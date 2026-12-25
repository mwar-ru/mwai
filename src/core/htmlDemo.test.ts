import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHtmlDemoGenerationPrompt,
  buildSimulatedProjectPreviewHtml,
  collectSampleProjectPaths,
  isPlaceholderPreviewHtml,
  resolvePolicyForHtmlDemoGeneration,
} from './htmlDemo';
import { SEED_PROJECTS } from '../data/seedData';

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
