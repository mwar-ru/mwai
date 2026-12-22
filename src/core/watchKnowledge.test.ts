import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WATCH_DIGEST_TEMPLATE,
  formatPlanMarkdown,
  isReadOnlyAgentPolicy,
  normalizeRemoteRepoInput,
  renderWatchDigestMarkdown,
  sanitizeProjectSlug,
} from './watchKnowledge';

test('isReadOnlyAgentPolicy blocks mutations for both plan and watch', () => {
  assert.equal(isReadOnlyAgentPolicy('plan'), true);
  assert.equal(isReadOnlyAgentPolicy('watch'), true);
  assert.equal(isReadOnlyAgentPolicy('auto'), false);
  assert.equal(isReadOnlyAgentPolicy('build'), false);
});

test('normalizeRemoteRepoInput parses GitHub/GitLab HTTPS, SSH, and owner/repo formats', () => {
  assert.equal(normalizeRemoteRepoInput('https://github.com/mwarr/mwai.git'), 'mwarr/mwai');
  assert.equal(normalizeRemoteRepoInput('https://github.com/mwar-ru/mwai'), 'mwar-ru/mwai');
  assert.equal(normalizeRemoteRepoInput('https://github.com/mwar-ru/mwai/actions'), 'mwar-ru/mwai');
  assert.equal(normalizeRemoteRepoInput('https://token@github.com/mwar-ru/mwai.git'), 'mwar-ru/mwai');
  assert.equal(normalizeRemoteRepoInput('ssh://git@github.com/mwar-ru/mwai.git'), 'mwar-ru/mwai');
  assert.equal(normalizeRemoteRepoInput('github.com/mwar-ru/mwai'), 'mwar-ru/mwai');
  assert.equal(normalizeRemoteRepoInput('git@github.com:mwarr/mwai.git'), 'mwarr/mwai');
  assert.equal(normalizeRemoteRepoInput('https://gitlab.com/team/app/issues'), 'team/app');
  assert.equal(normalizeRemoteRepoInput('https://gitlab.com/org/sub/app/-/pipelines'), 'org/sub/app');
  assert.equal(normalizeRemoteRepoInput('  mwarr/mwttt  '), 'mwarr/mwttt');
});

test('renderWatchDigestMarkdown applies custom and default templates cleanly', () => {
  const md = renderWatchDigestMarkdown({
    template: DEFAULT_WATCH_DIGEST_TEMPLATE,
    project: {
      name: 'mwttt',
      rootPath: '',
      remoteRepo: 'mwarr/mwttt',
      gitBranch: 'main',
      plan: null,
    },
    updatedAt: '2026-05-01T12:00:00Z',
    ciStatus: 'failed (#42)',
    alerts: 'Build failed on Windows runner',
  });
  assert.match(md, /# mwttt — Сводка наблюдения \(Watch\)/);
  assert.match(md, /mwarr\/mwttt/);
  assert.match(md, /только удалённый репозиторий/);
  assert.match(md, /failed \(#42\)/);
  assert.match(md, /Build failed on Windows runner/);
});

test('formatPlanMarkdown exports structured checklist and comments', () => {
  const md = formatPlanMarkdown('mwai', {
    id: 'p1',
    title: 'Релиз 0.3.0',
    goal: 'Watch mode + Telegram',
    createdAt: '2026-05-01',
    updatedAt: '2026-05-01',
    steps: [
      { id: 'step-1', title: 'Добавить Watch', status: 'done', aiNote: 'Готово' },
      { id: 'step-2', title: 'Настроить Telegram', status: 'in_progress' },
    ],
    comments: [{ id: 'c1', author: 'user', text: 'Без сервера', createdAt: '10:00' }],
  });
  assert.match(md, /- \[x\] \*\*step-1\*\*: Добавить Watch/);
  assert.match(md, /- \[-\] \*\*step-2\*\*: Настроить Telegram/);
  assert.match(md, /Без сервера/);
});

test('sanitizeProjectSlug strips unsafe path characters', () => {
  assert.equal(sanitizeProjectSlug('../My Project / v0.3!'), 'my-project-v0-3');
});
