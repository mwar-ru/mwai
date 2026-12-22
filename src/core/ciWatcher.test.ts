import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCiResumePrompt, parseCiToolOutcome } from './ciWatcher';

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
