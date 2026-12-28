import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCiResumePrompt,
  buildWatchCiNotificationMarkdown,
  CI_WAIT_MIN_INITIAL_DELAY_MS,
  CI_WAIT_POST_PUSH_GRACE_MS,
  detectTransientCiRunnerFailure,
  isCiRunFresh,
  isNoFreshRunCiOutput,
  isPushShellCommand,
  parseCiToolOutcome,
  resolveCiMinCreatedAtMs,
  resolveCiWaitPreDelayMs,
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

  const noFreshYet = parseCiToolOutcome(
    'CI (mwar-ru/mwai): ожидание регистрации нового запуска',
    '[CI_STATE:pending]\n[CI_NO_FRESH_RUN]\nОжидаем появления нового запуска после push.\nhttps://github.com/mwar-ru/mwai/actions',
    'ok',
  );
  assert.equal(noFreshYet.phase, 'pending');
  assert.equal(noFreshYet.runId, undefined);
  assert.equal(isNoFreshRunCiOutput('[CI_STATE:pending]\n[CI_NO_FRESH_RUN]'), true);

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

test('resolveCiWaitPreDelayMs enforces grace window after git push and skips when run_id is explicit', () => {
  const pushAt = 1_700_000_000_000;
  assert.equal(
    resolveCiWaitPreDelayMs({
      recentPushAtMs: pushAt,
      nowMs: pushAt + 1500,
    }),
    CI_WAIT_POST_PUSH_GRACE_MS - 1500,
  );
  assert.equal(
    resolveCiWaitPreDelayMs({
      recentPushAtMs: pushAt,
      nowMs: pushAt + CI_WAIT_POST_PUSH_GRACE_MS + 500,
    }),
    0,
  );
  assert.equal(
    resolveCiWaitPreDelayMs({
      recentPushAtMs: undefined,
      nowMs: pushAt + 1000,
    }),
    CI_WAIT_MIN_INITIAL_DELAY_MS,
  );
  assert.equal(
    resolveCiWaitPreDelayMs({
      hasExplicitRunId: true,
      recentPushAtMs: pushAt,
      nowMs: pushAt + 500,
    }),
    0,
  );
  assert.equal(
    resolveCiWaitPreDelayMs({
      skipInitialDelay: true,
      recentPushAtMs: pushAt,
      nowMs: pushAt + 500,
    }),
    0,
  );
});

test('isPushShellCommand, resolveCiMinCreatedAtMs, and isCiRunFresh filter stale pre-push runs cleanly', () => {
  assert.equal(isPushShellCommand('git push origin main'), true);
  assert.equal(isPushShellCommand('git add . && git commit -m "x" && git -C repo push --tags'), true);
  assert.equal(isPushShellCommand('git status --short'), false);

  const pushAt = 1_700_000_100_000;
  const minTs = resolveCiMinCreatedAtMs({ recentPushAtMs: pushAt });
  assert.equal(minTs, pushAt - 5000);

  assert.equal(
    isCiRunFresh({ runCreatedAtMs: pushAt - 20_000, minCreatedAtMs: minTs }),
    false,
  );
  assert.equal(
    isCiRunFresh({ runCreatedAtMs: pushAt + 2000, minCreatedAtMs: minTs }),
    true,
  );
  assert.equal(
    isCiRunFresh({
      runCreatedAtMs: pushAt + 2000,
      minCreatedAtMs: minTs,
      runHeadSha: 'deadbeef123456',
      expectedHeadSha: 'cafe0000123456',
    }),
    false,
  );
  assert.equal(
    isCiRunFresh({
      runCreatedAtMs: pushAt - 9000,
      minCreatedAtMs: minTs,
      runHeadSha: 'abcdef1234567890',
      expectedHeadSha: 'abcdef12',
    }),
    true,
  );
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

test('detectTransientCiRunnerFailure detects hosted runner acquisition errors and rejects real or mixed build failures', () => {
  const hostedRunnerOutage = [
    '[CI_STATE:failure]',
    'Упавшие джобы:',
    '  ✗ Джоба «desktop-macos» (#161916776193) [cancelled]',
    '    https://github.com/mwar-ru/mwTasky/actions/runs/52349962269/job/161916776193',
    '    [failure] .github:1: The job was not acquired by Runner of type hosted even after multiple attempts',
    '    (Лог джобы #161916776193 недоступен: HTTP 404 Not Found; проверьте право actions:read у токена)',
  ].join('\n');

  const transientRes = detectTransientCiRunnerFailure(
    hostedRunnerOutage,
    'CI (mwar-ru/mwTasky): #52349962269 — failure',
  );
  assert.equal(transientRes.isTransientRunnerFailure, true);
  assert.deepEqual(transientRes.matchedJobs, ['desktop-macos']);
  assert.ok(transientRes.matchedPatterns.length > 0);

  const mixedRun = [
    hostedRunnerOutage,
    '  ✗ Джоба «desktop-windows» (#161916776194) [failure]',
    '    Упавшие шаги: Build Tauri app',
    '    error[E0425]: cannot find value `missing_var` in this scope',
  ].join('\n');

  const mixedRes = detectTransientCiRunnerFailure(mixedRun, 'CI failure');
  assert.equal(mixedRes.isTransientRunnerFailure, false);

  const realBuildFailure = [
    '[CI_STATE:failure]',
    'Упавшие джобы:',
    '  ✗ Джоба «typecheck» (#161916776195) [failure]',
    '    Упавшие шаги: npm run lint',
    '    src/App.tsx(12,5): error TS2322: Type string is not assignable to type number.',
  ].join('\n');

  const realRes = detectTransientCiRunnerFailure(realBuildFailure, 'CI failure');
  assert.equal(realRes.isTransientRunnerFailure, false);
});

