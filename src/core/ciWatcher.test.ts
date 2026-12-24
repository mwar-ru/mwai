import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCiResumePrompt,
  buildWatchCiNotificationMarkdown,
  parseCiToolOutcome,
  resolveProjectRepoWebUrl,
} from './ciWatcher';

test('parseCiToolOutcome classifies pending, failure, and success CI states reliably', () => {
  const pending = parseCiToolOutcome(
    'CI (mwar-ru/mwai): #18422 — queued',
    '[CI_STATE:pending]\n- [queued/pending] #18422 Release (main) — v0.2.4\n  https://github.com/mwar-ru/mwai/actions/runs/18422',
    'ok',
  );
  assert.equal(pending.phase, 'pending');
  assert.equal(pending.runId, 18422);
  assert.equal(pending.webUrl, 'https://github.com/mwar-ru/mwai/actions/runs/18422');

  const failed = parseCiToolOutcome(
    'CI (mwar-ru/mwai): #18422 — failure',
    '[CI_STATE:failure]\n- [completed/failure] #18422 Release (main)\n✗ Джоба «build-android» [failure]',
    'error',
  );
  assert.equal(failed.phase, 'failure');
  assert.equal(failed.runId, 18422);

  const ok = parseCiToolOutcome(
    'CI (mwar-ru/mwai): #18423 — success',
    '[CI_STATE:success]\n- [completed/success] #18423 Release (main)',
    'ok',
  );
  assert.equal(ok.phase, 'success');
  assert.equal(ok.runId, 18423);

  const rateLimited = parseCiToolOutcome(
    'GitHub API rate limit (HTTP 403/429 — укажите GITHUB_TOKEN или увеличьте интервал Watch)',
    'Не удалось получить список запусков для mwar-ru/mwai.',
    'error',
  );
  assert.equal(rateLimited.phase, 'error');
  assert.equal(rateLimited.isRateLimited, true);

  const noOrigin = parseCiToolOutcome(
    'Не удалось определить репозиторий (origin)',
    'origin=. Укажите аргумент {"repo": "owner/name"}.',
    'error',
  );
  assert.equal(noOrigin.phase, 'error');
  assert.equal(Boolean(noOrigin.isRateLimited), false);
});

test('buildCiResumePrompt generates clear continuation prompts for both failure and success', () => {
  const failPrompt = buildCiResumePrompt({
    phase: 'failure',
    runId: 9001,
    branch: 'main',
    summary: 'CI failure',
    output: '[CI_STATE:failure]\n✗ build-windows failed on cargo check',
  });
  assert.match(failPrompt, /#9001/);
  assert.match(failPrompt, /ОШИБКОЙ/);
  assert.match(failPrompt, /git_ci_wait/);
  assert.doesNotMatch(failPrompt, /\[CI_STATE:/);

  const okPrompt = buildCiResumePrompt({
    phase: 'success',
    runId: 9002,
    branch: 'main',
    summary: 'CI success',
    output: '[CI_STATE:success]\nAll checks green',
  });
  assert.match(okPrompt, /УСПЕШНО/);
  assert.match(okPrompt, /#9002/);
});

test('resolveProjectRepoWebUrl resolves direct repo links from CI runs, remotes, and summaries', () => {
  assert.equal(
    resolveProjectRepoWebUrl({
      ciRunUrl: 'https://github.com/mwar-ru/mwai/actions/runs/51554213821',
    }),
    'https://github.com/mwar-ru/mwai',
  );
  assert.equal(
    resolveProjectRepoWebUrl({
      ciRunUrl: 'https://gitlab.company.internal/team/backend/-/pipelines/9876',
    }),
    'https://gitlab.company.internal/team/backend',
  );
  assert.equal(
    resolveProjectRepoWebUrl({
      remoteRepo: 'git@github.com:mwar-ru/mwai.git',
    }),
    'https://github.com/mwar-ru/mwai',
  );
  assert.equal(
    resolveProjectRepoWebUrl({
      remoteRepo: 'mwar-ru/mwai',
      gitService: 'gitea',
      gitServiceUrl: 'https://git.example.org/',
    }),
    'https://git.example.org/mwar-ru/mwai',
  );
  assert.equal(
    resolveProjectRepoWebUrl({
      ciSummaryText: 'В очереди / выполняется — CI (mwar-ru/mwai): #51554213821 · v0.6.3 — queued',
    }),
    'https://github.com/mwar-ru/mwai',
  );
});

test('buildWatchCiNotificationMarkdown renders linked project name, CI run link, and direct repo link without duplicates', () => {
  const md = buildWatchCiNotificationMarkdown({
    prefixLabel: 'Watch',
    projectName: 'mwai',
    summary: 'запущен новый Actions/CI — CI (mwar-ru/mwai): #51554213821',
    runUrl: 'https://github.com/mwar-ru/mwai/actions/runs/51554213821',
    repoUrl: 'https://github.com/mwar-ru/mwai',
  });
  assert.match(md, /\*\*Watch \[\[mwai\]\(https:\/\/github\.com\/mwar-ru\/mwai\)\]\*\*/);
  assert.match(md, /\[Открыть запуск на GitHub\]\(https:\/\/github\.com\/mwar-ru\/mwai\/actions\/runs\/51554213821\)/);
  assert.match(md, /\[Открыть репозиторий\]\(https:\/\/github\.com\/mwar-ru\/mwai\)/);

  const deduped = buildWatchCiNotificationMarkdown({
    prefixLabel: 'Watch',
    projectName: 'mwai',
    summary: 'готово',
    runUrl: 'https://github.com/mwar-ru/mwai',
    repoUrl: 'https://github.com/mwar-ru/mwai',
  });
  assert.equal((deduped.match(/Открыть репозиторий/g) || []).length, 0);
});
