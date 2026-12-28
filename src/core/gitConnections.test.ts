import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRemoteRepoPlaceholder,
  buildRemoteRepoWebUrlForConnection,
  DEFAULT_MIGRATED_GIT_CONNECTION_ID,
  ensureGitConnections,
  extractOwnerFromGitVerifySummary,
  formatGitConnectionDisplayName,
  formatProjectGitTargetsForPrompt,
  mergePortableGitConnections,
  resolveProjectGitConnection,
  stripGitConnectionTokens,
  syncLegacyGitFieldsFromConnections,
} from './gitConnections';
import type { GitServiceConnection } from '../types/mwai';

test('ensureGitConnections migrates legacy pre-0.8.13 settings into default connection for all existing projects', () => {
  const legacySettings = {
    gitService: 'gitlab' as const,
    gitServiceUrl: 'https://git.company.local',
    gitServiceToken: 'glpat-secret-123',
  };
  const conns = ensureGitConnections(legacySettings);
  assert.equal(conns.length, 1);
  assert.equal(conns[0].id, DEFAULT_MIGRATED_GIT_CONNECTION_ID);
  assert.equal(conns[0].service, 'gitlab');
  assert.equal(conns[0].url, 'https://git.company.local');
  assert.equal(conns[0].token, 'glpat-secret-123');
  assert.equal(conns[0].isDefault, true);

  // Existing project with no gitConnectionId resolves to that exact migrated connection
  const resolved = resolveProjectGitConnection({ remoteRepo: 'team/app' }, legacySettings);
  assert.equal(resolved.id, DEFAULT_MIGRATED_GIT_CONNECTION_ID);
  assert.equal(resolved.service, 'gitlab');
  assert.equal(resolved.token, 'glpat-secret-123');
});

test('buildRemoteRepoPlaceholder uses real connected owner instead of generic owner when available', () => {
  const ghConn: GitServiceConnection = {
    id: 'gh-1',
    service: 'github',
    url: 'https://github.com',
    owner: 'mwar-ru',
    isDefault: true,
  };
  assert.equal(
    buildRemoteRepoPlaceholder({
      connection: ghConn,
      projectName: 'mwai',
      includeLocalHint: true,
    }),
    'mwar-ru/mwai или оставьте пустым для локальной работы',
  );
  assert.equal(
    buildRemoteRepoPlaceholder({
      connection: ghConn,
      includeUrlHint: true,
    }),
    'mwar-ru/repo или https://github.com/mwar-ru/repo',
  );

  // Falls back cleanly when no owner is known yet
  const unverified: GitServiceConnection = {
    id: 'gl-1',
    service: 'gitlab',
    url: 'https://gitlab.com',
  };
  assert.equal(
    buildRemoteRepoPlaceholder({
      connection: unverified,
      includeLocalHint: true,
    }),
    'owner/repo или оставьте пустым для локальной работы',
  );
});

test('multi-service connections preserve per-project binding, mirrors, and custom host web URLs', () => {
  const connections: GitServiceConnection[] = [
    {
      id: 'gh-main',
      service: 'github',
      url: 'https://github.com',
      owner: 'mwar-ru',
      token: 'ghp_one',
      isDefault: true,
    },
    {
      id: 'gl-work',
      service: 'gitlab',
      url: 'https://git.work.example',
      owner: 'dev-team',
      token: 'glpat_two',
      isDefault: false,
    },
  ];
  const syncedLegacy = syncLegacyGitFieldsFromConnections(connections);
  assert.equal(syncedLegacy.gitService, 'github');
  assert.equal(syncedLegacy.gitServiceToken, 'ghp_one');

  // Legacy project without explicit gitConnectionId inherits default GitHub
  assert.equal(resolveProjectGitConnection({}, syncedLegacy).id, 'gh-main');
  // Project bound to GitLab resolves to GitLab
  const workProjConn = resolveProjectGitConnection({ gitConnectionId: 'gl-work' }, syncedLegacy);
  assert.equal(workProjConn.id, 'gl-work');
  assert.equal(workProjConn.token, 'glpat_two');

  assert.equal(formatGitConnectionDisplayName(workProjConn), 'GitLab/dev-team');
  assert.equal(
    buildRemoteRepoWebUrlForConnection('dev-team/portal', workProjConn),
    'https://git.work.example/dev-team/portal',
  );

  const promptBlock = formatProjectGitTargetsForPrompt(
    {
      gitConnectionId: 'gh-main',
      remoteRepo: 'mwar-ru/mwai',
      extraRemoteTargets: [
        { connectionId: 'gl-work', remoteRepo: 'dev-team/mwai', remoteName: 'gitlab' },
      ],
    },
    syncedLegacy,
  );
  assert.match(promptBlock, /GitHub\/mwar-ru/);
  assert.match(promptBlock, /GitLab\/dev-team/);
  assert.match(promptBlock, /git remote «gitlab»/);
});

test('portable sync strips Git tokens and preserves device-local tokens on merge', () => {
  const local: GitServiceConnection[] = [
    {
      id: 'gh-main',
      service: 'github',
      url: 'https://github.com',
      owner: 'mwar-ru',
      token: 'ghp_local_secret',
      isDefault: true,
    },
  ];
  const stripped = stripGitConnectionTokens(local);
  assert.equal(stripped[0].token, undefined);
  assert.equal(stripped[0].owner, 'mwar-ru');

  const incoming: GitServiceConnection[] = [
    ...stripped,
    {
      id: 'gitea-home',
      service: 'gitea',
      url: 'https://codeberg.org',
      owner: 'mwar',
      isDefault: false,
    },
  ];
  const merged = mergePortableGitConnections(incoming, local);
  assert.equal(merged.length, 2);
  assert.equal(merged.find((c) => c.id === 'gh-main')?.token, 'ghp_local_secret');
  assert.equal(merged.find((c) => c.id === 'gitea-home')?.owner, 'mwar');
  assert.equal(merged.find((c) => c.id === 'gitea-home')?.token, undefined);
});

test('extractOwnerFromGitVerifySummary extracts real owner from verification strings', () => {
  assert.equal(
    extractOwnerFromGitVerifySummary(
      'Применено глобально: user.name=mwar_ru · Подключение к github подтверждено: mwar-ru · origin доступен',
    ),
    'mwar-ru',
  );
  assert.equal(extractOwnerFromGitVerifySummary('Подключение к gitlab подтверждено: аккаунт подтверждён'), '');
});
