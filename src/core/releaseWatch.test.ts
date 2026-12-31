import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMergedCiReleaseFeedMarkdown,
  buildMergedCiReleaseTriggerPayload,
  buildReleaseFeedMarkdown,
  buildReleaseFingerprint,
  buildReleasePublishedTriggerPayload,
  cleanReleaseNotesMarkdown,
  doesCiRunCorrelateWithRelease,
  isNewUnseenRelease,
  shouldMergeReleaseWithCi,
  shouldShowReleaseNotesInFeed,
  shouldWatchReleases,
  type ProjectReleaseInfo,
} from './releaseWatch';
import { formatTelegramTriggerMessage, formatTelegramTriggerMessageHtml } from './triggersTelegram';
import { buildUnifiedNotificationEnvelope } from './notificationChannels';

const SAMPLE_RELEASE: ProjectReleaseInfo = {
  service: 'github',
  repoSlug: 'mwar-ru/mwai',
  tagName: 'v0.7.11',
  name: 'mwai v0.7.11',
  body: '## Что нового\r\n- Описание обновлений в ленте проекта, хуках и Telegram.\r\n- Объединение зелёного CI с новым релизом.',
  htmlUrl: 'https://github.com/mwar-ru/mwai/releases/tag/v0.7.11',
  targetCommitish: 'abc1234567890fedcba9876543210',
  publishedAt: '2026-12-25T13:20:00Z',
  assetsCount: 3,
};

test('isNewUnseenRelease and buildReleaseFingerprint ignore drafts and already seen tags', () => {
  const fp = buildReleaseFingerprint(SAMPLE_RELEASE);
  assert.equal(fp, 'v0.7.11::2026-12-25T13:20:00Z');

  assert.equal(isNewUnseenRelease(SAMPLE_RELEASE, null), true);
  assert.equal(isNewUnseenRelease({ ...SAMPLE_RELEASE, draft: true }, null), false);
  assert.equal(
    isNewUnseenRelease(SAMPLE_RELEASE, { lastReleaseFingerprint: fp }),
    false,
  );
  assert.equal(
    isNewUnseenRelease(SAMPLE_RELEASE, { lastReleaseTag: 'refs/tags/V0.7.11' }),
    false,
  );
  assert.equal(
    isNewUnseenRelease(SAMPLE_RELEASE, { lastReleaseTag: 'v0.7.10', lastReleaseFingerprint: 'v0.7.10::2026-12-24' }),
    true,
  );
});

test('cleanReleaseNotesMarkdown normalizes CRLF and truncates cleanly at line boundary', () => {
  assert.equal(
    cleanReleaseNotesMarkdown('A\r\n\r\n\r\nB'),
    'A\n\nB',
  );
  const longText = `${'Первая строка описания\n'.repeat(10)}Хвост`;
  const truncated = cleanReleaseNotesMarkdown(longText, 90);
  assert.ok(truncated.endsWith('\n…'));
  assert.ok(truncated.length <= 95);
});

test('release feed/merge/watch config helpers honor project overrides and global defaults', () => {
  assert.equal(shouldWatchReleases(undefined), true);
  assert.equal(shouldWatchReleases({ enabled: false, intervalSec: 60, watchCi: true, watchGit: true, watchFiles: false, autoUpdateDigest: false, watchReleases: false }), false);
  assert.equal(shouldMergeReleaseWithCi(undefined), true);
  assert.equal(shouldMergeReleaseWithCi({ mergeReleaseWithCi: false }), false);
  assert.equal(shouldShowReleaseNotesInFeed({ globalShowReleaseNotesInFeed: false }), false);
  assert.equal(
    shouldShowReleaseNotesInFeed({
      projectWatchConfig: { showReleaseNotesInFeed: true },
      globalShowReleaseNotesInFeed: false,
    }),
    true,
  );
  assert.equal(
    shouldShowReleaseNotesInFeed({
      projectWatchConfig: { showReleaseNotesInFeed: false },
      globalShowReleaseNotesInFeed: true,
    }),
    false,
  );
});

test('doesCiRunCorrelateWithRelease matches SHA, tag branch, release workflow, and CI time window', () => {
  const started = Date.parse('2026-12-25T13:15:00Z');
  const completed = Date.parse('2026-12-25T13:21:00Z');

  assert.deepEqual(
    doesCiRunCorrelateWithRelease(
      { expectedHeadSha: 'abc1234567', ciStartedAtMs: started, ciCompletedAtMs: completed },
      SAMPLE_RELEASE,
      completed,
    ),
    { correlates: true, reason: 'sha_match' },
  );

  assert.deepEqual(
    doesCiRunCorrelateWithRelease(
      { branch: 'v0.7.11', ciStartedAtMs: started, ciCompletedAtMs: completed },
      { ...SAMPLE_RELEASE, targetCommitish: 'main' },
      completed,
    ),
    { correlates: true, reason: 'branch_tag_match' },
  );

  assert.deepEqual(
    doesCiRunCorrelateWithRelease(
      { workflowName: 'Release Build', branch: 'main', ciStartedAtMs: started, ciCompletedAtMs: completed },
      { ...SAMPLE_RELEASE, targetCommitish: 'main' },
      completed,
    ),
    { correlates: true, reason: 'release_workflow_window' },
  );

  assert.deepEqual(
    doesCiRunCorrelateWithRelease(
      { branch: 'main', workflowName: 'CI', ciStartedAtMs: started, ciCompletedAtMs: completed },
      { ...SAMPLE_RELEASE, targetCommitish: 'main' },
      completed,
    ),
    { correlates: true, reason: 'published_during_ci_window' },
  );

  // Old unrelated release from yesterday must NOT merge with today's CI run
  const yesterdayRelease: ProjectReleaseInfo = {
    ...SAMPLE_RELEASE,
    tagName: 'v0.7.10',
    targetCommitish: 'deadbeef1234',
    publishedAt: '2026-12-24T09:00:00Z',
  };
  assert.deepEqual(
    doesCiRunCorrelateWithRelease(
      {
        expectedHeadSha: '999988887777',
        branch: 'main',
        workflowName: 'Tests',
        ciStartedAtMs: started,
        ciCompletedAtMs: completed,
      },
      yesterdayRelease,
      completed,
    ),
    { correlates: false },
  );
});

test('feed, Telegram HTML, and Webhook envelope honor includeReleaseNotes toggles and merged CI+release payloads', () => {
  const mergedFeedWithNotes = buildMergedCiReleaseFeedMarkdown({
    prefixLabel: 'Watch: сборка успешно завершена',
    projectName: 'mwai',
    ciSummary: 'Успешно — CI #610 (main)',
    release: SAMPLE_RELEASE,
    runUrl: 'https://github.com/mwar-ru/mwai/actions/runs/610',
    repoUrl: 'https://github.com/mwar-ru/mwai',
    showReleaseNotes: true,
  });
  assert.match(mergedFeedWithNotes, /Релиз \[v0\.7\.11\]/);
  assert.match(mergedFeedWithNotes, /Открыть релиз v0\.7\.11/);
  assert.match(mergedFeedWithNotes, /Описание обновления \(v0\.7\.11\)/);
  assert.match(mergedFeedWithNotes, /Объединение зелёного CI с новым релизом/);

  const mergedFeedWithoutNotes = buildMergedCiReleaseFeedMarkdown({
    prefixLabel: 'CI завершён успешно',
    projectName: 'mwai',
    ciSummary: 'CI #610 зелёный',
    release: SAMPLE_RELEASE,
    showReleaseNotes: false,
  });
  assert.match(mergedFeedWithoutNotes, /Релиз \[v0\.7\.11\]/);
  assert.equal(mergedFeedWithoutNotes.includes('Описание обновления'), false);

  const standaloneFeed = buildReleaseFeedMarkdown({
    projectName: 'mwai',
    release: SAMPLE_RELEASE,
    repoUrl: 'https://github.com/mwar-ru/mwai',
    showReleaseNotes: true,
    sourceModeLabel: 'Watch',
  });
  assert.match(standaloneFeed, /Watch · Новый релиз/);
  assert.match(standaloneFeed, /файлов: 3/);
  assert.match(standaloneFeed, /Описание обновлений в ленте проекта/);

  const mergedTrigger = buildMergedCiReleaseTriggerPayload({
    projectId: 'proj-mwai',
    projectName: 'mwai',
    ciTitle: 'Watch: сборка завершена успешно',
    ciSummary: 'CI #610 success',
    ciRunId: 610,
    ciBranch: 'main',
    ciWebUrl: 'https://github.com/mwar-ru/mwai/actions/runs/610',
    repoUrl: 'https://github.com/mwar-ru/mwai',
    release: SAMPLE_RELEASE,
  });
  assert.equal(mergedTrigger.kind, 'ci_passed');
  assert.equal(mergedTrigger.release?.mergedWithCi, true);

  const tgHtmlWithNotes = formatTelegramTriggerMessageHtml({
    ...mergedTrigger,
    includeReleaseNotes: true,
  });
  assert.match(tgHtmlWithNotes, /\+ Релиз v0\.7\.11/);
  assert.match(
    tgHtmlWithNotes,
    /<a href="https:\/\/github\.com\/mwar-ru\/mwai\/releases\/tag\/v0\.7\.11">Открыть релиз<\/a>/,
  );
  assert.match(tgHtmlWithNotes, /<blockquote expandable>/);
  assert.match(tgHtmlWithNotes, /Объединение зелёного CI с новым релизом/);

  const tgHtmlNoNotes = formatTelegramTriggerMessageHtml({
    ...mergedTrigger,
    includeReleaseNotes: false,
  });
  assert.match(tgHtmlNoNotes, /\+ Релиз v0\.7\.11/);
  assert.equal(tgHtmlNoNotes.includes('<blockquote'), false);
  assert.equal(tgHtmlNoNotes.includes('Описание обновлений в ленте проекта'), false);

  const releasePayload = buildReleasePublishedTriggerPayload({
    projectId: 'proj-mwai',
    projectName: 'mwai',
    release: SAMPLE_RELEASE,
    repoUrl: 'https://github.com/mwar-ru/mwai',
    sourceLabel: 'Watch',
  });
  assert.equal(releasePayload.kind, 'release_published');

  const tgPlain = formatTelegramTriggerMessage({
    ...releasePayload,
    includeReleaseNotes: true,
  });
  assert.match(tgPlain, /🚀/);
  assert.match(tgPlain, /Описание обновления \(v0\.7\.11\):/);

  const envWithNotes = buildUnifiedNotificationEnvelope(
    { ...releasePayload, includeReleaseNotes: true },
    'HOME-PC',
    true,
  );
  assert.equal(envWithNotes.kind, 'release_published');
  assert.ok(envWithNotes.release?.notes?.includes('Объединение зелёного CI'));

  const envNoNotes = buildUnifiedNotificationEnvelope(
    { ...releasePayload, includeReleaseNotes: false },
    'HOME-PC',
    true,
  );
  assert.equal(envNoNotes.release?.tagName, 'v0.7.11');
  assert.equal(envNoNotes.release?.notes, undefined);
});

test('stub bare-tag releases are detected, deferred while CI is active, and upgraded when real notes arrive', async () => {
  const {
    isStubReleaseBody,
    hasRichReleaseNotes,
    shouldDeferStubReleaseWhileCiActive,
  } = await import('./releaseWatch');
  const { normalizeGitWebUrl, parseCiToolOutcome, resolveProjectRepoWebUrl } = await import('./ciWatcher');
  const { buildCiSuccessDigestMarkdown } = await import('./triggersTelegram');

  assert.equal(isStubReleaseBody('v0.8.18', 'Release v0.8.18'), true);
  assert.equal(isStubReleaseBody('v0.8.18', ''), true);
  assert.equal(isStubReleaseBody('v0.8.18', 'v0.8.18'), true);
  assert.equal(isStubReleaseBody('v0.8.18', '## Улучшено\n- Реальное описание обновления'), false);
  assert.equal(hasRichReleaseNotes({ tagName: 'v0.8.18', body: 'Release v0.8.18' }), false);
  assert.equal(hasRichReleaseNotes(SAMPLE_RELEASE), true);

  const stubAtomRelease: ProjectReleaseInfo = {
    service: 'github',
    repoSlug: 'mwar-ru/mwai',
    tagName: 'v0.8.18',
    name: 'v0.8.18',
    body: 'Release v0.8.18',
    htmlUrl: 'https://github.com/mwar-ru/mwai/releases/tag/v0.8.18',
    assetsCount: 0,
  };

  // While CI is pending or errored (rate-limited), do not prematurely emit a bare-tag stub
  assert.equal(
    shouldDeferStubReleaseWhileCiActive({
      release: stubAtomRelease,
      ciPhase: 'pending',
      mergeReleaseWithCi: true,
    }),
    true,
  );
  assert.equal(
    shouldDeferStubReleaseWhileCiActive({
      release: stubAtomRelease,
      ciPhase: 'error',
      mergeReleaseWithCi: true,
    }),
    true,
  );
  // Real release with rich notes is never deferred
  assert.equal(
    shouldDeferStubReleaseWhileCiActive({
      release: SAMPLE_RELEASE,
      ciPhase: 'pending',
      mergeReleaseWithCi: true,
    }),
    false,
  );

  // Even if v0.8.18 was previously recorded as a stub, arriving real release notes MUST be treated as unseen!
  const richReleaseV0818: ProjectReleaseInfo = {
    ...stubAtomRelease,
    body: '## Улучшено\n- Компактная группировка Watch и CI.\n- Семантические цвета статусов.',
    assetsCount: 5,
  };
  assert.equal(
    isNewUnseenRelease(richReleaseV0818, {
      lastReleaseTag: 'v0.8.18',
      lastReleaseFingerprint: buildReleaseFingerprint(stubAtomRelease),
      lastReleaseHadRichNotes: false,
    }),
    true,
  );
  assert.equal(
    isNewUnseenRelease(richReleaseV0818, {
      lastReleaseTag: 'v0.8.18',
      lastReleaseFingerprint: buildReleaseFingerprint(richReleaseV0818),
      lastReleaseHadRichNotes: true,
    }),
    false,
  );

  // API URLs from GitHub error messages must normalize cleanly to github.com/owner/repo
  assert.equal(
    normalizeGitWebUrl('https://api.github.com/repos/mwar-ru/mwai/actions/runs?per_page=5'),
    'https://github.com/mwar-ru/mwai/actions/runs',
  );
  assert.equal(
    resolveProjectRepoWebUrl({
      ciRunUrl: 'https://api.github.com/repos/mwar-ru/mwai/actions/runs?per_page=5',
      remoteRepo: 'mwar-ru/mwai',
      gitService: 'github',
    }),
    'https://github.com/mwar-ru/mwai',
  );
  const parsedErr = parseCiToolOutcome(
    'GitHub API rate limit',
    'Не удалось получить список запусков для mwar-ru/mwai (https://api.github.com/repos/mwar-ru/mwai/actions/runs?per_page=5). Вручную: https://github.com/mwar-ru/mwai/actions',
    'error',
  );
  assert.equal(parsedErr.webUrl, 'https://github.com/mwar-ru/mwai/actions');

  const tgHtmlFixedLink = formatTelegramTriggerMessageHtml(
    buildReleasePublishedTriggerPayload({
      projectId: 'proj-mwai',
      projectName: 'mwai',
      release: richReleaseV0818,
      repoUrl: 'https://api.github.com/repos/mwar-ru/mwai',
      sourceLabel: 'Watch',
    }),
  );
  assert.equal(tgHtmlFixedLink.includes('api.github.com'), false);
  assert.equal(tgHtmlFixedLink.includes('repos/mwar-ru/mwai'), false);
  assert.match(tgHtmlFixedLink, /https:\/\/github\.com\/mwar-ru\/mwai/);
  assert.match(tgHtmlFixedLink, />mwar-ru\/mwai</);

  const ciOkMd = buildCiSuccessDigestMarkdown({
    projectName: 'mwai',
    title: 'Watch: сборка успешно завершена',
    summary: 'Успешно — CI (mwar-ru/mwai): #52975723653 · v0.8.18 — success',
    runId: 52975723653,
    branch: 'v0.8.18',
    webUrl: 'https://github.com/mwar-ru/mwai/actions/runs/52975723653',
    repoUrl: 'https://api.github.com/repos/mwar-ru/mwai',
    rawOutput: '[CI_STATE:success]\n- [completed/success] #52975723653 Release (v0.8.18)',
  });
  assert.match(ciOkMd, /# Watch: сборка успешно завершена — mwai/);
  assert.match(ciOkMd, /52975723653/);
  assert.match(ciOkMd, /https:\/\/github\.com\/mwar-ru\/mwai/);
  assert.equal(ciOkMd.includes('api.github.com'), false);
});

