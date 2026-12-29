import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyProjectPermissionPreset,
  classifyShellCommandCapability,
  createDefaultProjectPermissions,
  detectProjectPermissionPreset,
  evaluateAgentToolPermission,
  formatProjectPermissionsForPrompt,
  isForbiddenRepoDeletionCommand,
  normalizeProjectPermissions,
} from './projectPermissions';

test('default project permissions require user confirmation for all important actions', () => {
  const perms = createDefaultProjectPermissions(false);
  assert.equal(perms.githubRead, 'allow');
  assert.equal(perms.githubWrite, 'ask');
  assert.equal(perms.gitLocalWrite, 'ask');
  assert.equal(perms.localBuildAndTest, 'ask');
  assert.equal(perms.shellCommands, 'ask');
  assert.equal(perms.installDependencies, 'ask');
  assert.equal(detectProjectPermissionPreset(perms), 'ask_default');

  const full = applyProjectPermissionPreset('full_control');
  assert.equal(full.installDependencies, 'allow');
  assert.equal(full.githubWrite, 'allow');
  assert.equal(detectProjectPermissionPreset(full), 'full_control');

  const restricted = applyProjectPermissionPreset('restricted');
  assert.equal(restricted.localBuildAndTest, 'deny');
  assert.equal(restricted.shellCommands, 'deny');
  assert.equal(detectProjectPermissionPreset(restricted), 'restricted');
});

test('classifyShellCommandCapability distinguishes install, build/test, git, github, and generic shell', () => {
  assert.equal(classifyShellCommandCapability('npm install zod'), 'installDependencies');
  assert.equal(classifyShellCommandCapability('winget install Git.Git'), 'installDependencies');
  assert.equal(classifyShellCommandCapability('cargo test --workspace'), 'localBuildAndTest');
  assert.equal(classifyShellCommandCapability('npm run build'), 'localBuildAndTest');
  assert.equal(classifyShellCommandCapability('git push origin main --tags'), 'githubWrite');
  assert.equal(classifyShellCommandCapability('git commit -m "feat: x"'), 'gitLocalWrite');
  assert.equal(classifyShellCommandCapability('ls -la'), 'shellCommands');
  assert.equal(isForbiddenRepoDeletionCommand('gh repo delete mwar-ru/mwai --yes'), true);
});

test('evaluateAgentToolPermission blocks repo deletion always and enforces deny/ask/allow', () => {
  const full = applyProjectPermissionPreset('full_control');
  const delRes = evaluateAgentToolPermission({
    toolName: 'github_repo_manage',
    args: { action: 'delete_repo' },
    permissions: full,
    policy: 'build',
  });
  assert.equal(delRes.decision, 'deny');
  assert.equal(delRes.capability, 'forbidden');

  const askRes = evaluateAgentToolPermission({
    toolName: 'github_repo_create',
    args: { name: 'new-proj' },
    permissions: createDefaultProjectPermissions(false),
    policy: 'build',
  });
  assert.equal(askRes.decision, 'ask');

  const denyRes = evaluateAgentToolPermission({
    toolName: 'git_push',
    args: { remote: 'origin', branch: 'main' },
    permissions: applyProjectPermissionPreset('restricted'),
    policy: 'build',
  });
  assert.equal(denyRes.decision, 'deny');
  assert.ok(denyRes.workaroundHint && denyRes.workaroundHint.includes('скрипт'));

  const allowRes = evaluateAgentToolPermission({
    toolName: 'github_repo_create',
    args: { name: 'new-proj' },
    permissions: full,
    policy: 'build',
  });
  assert.equal(allowRes.decision, 'allow');

  // Read-only branch list stays allowed even when gitLocalWrite is ask
  const listBranches = evaluateAgentToolPermission({
    toolName: 'git_branch',
    args: { action: 'list' },
    permissions: createDefaultProjectPermissions(false),
    policy: 'plan',
  });
  assert.equal(listBranches.decision, 'allow');
});

test('formatProjectPermissionsForPrompt guides agent on missing remote repo and denied workaround', () => {
  const perms = normalizeProjectPermissions({ localBuildAndTest: 'deny' }, false);
  const prompt = formatProjectPermissionsForPrompt({
    projectName: 'local-app',
    remoteRepo: '',
    permissions: perms,
    githubTokenConfigured: true,
  });
  assert.match(prompt, /github_repo_find/);
  assert.match(prompt, /github_repo_create/);
  assert.match(prompt, /ПОЛНОМ ЗАПРЕТЕ/);
  assert.match(prompt, /скрипт/);
});

test('evaluateAgentToolPermission allows workspace_list_projects and honors githubRead for remote_repo_* tools', () => {
  const perms = createDefaultProjectPermissions(false);

  const listProjects = evaluateAgentToolPermission({
    toolName: 'workspace_list_projects',
    args: {},
    permissions: applyProjectPermissionPreset('restricted'),
    policy: 'watch',
  });
  assert.equal(listProjects.decision, 'allow');

  for (const toolName of [
    'remote_repo_list_user_repos',
    'remote_repo_list_files',
    'remote_repo_read_file',
    'remote_repo_search_code',
  ]) {
    const allowed = evaluateAgentToolPermission({
      toolName,
      args: { repo: 'mwar-ru/other-repo' },
      permissions: perms,
      policy: 'plan',
    });
    assert.equal(allowed.decision, 'allow');
    assert.equal(allowed.capability, 'githubRead');

    const denied = evaluateAgentToolPermission({
      toolName,
      args: { repo: 'mwar-ru/other-repo' },
      permissions: { ...perms, githubRead: 'deny' },
      policy: 'auto',
    });
    assert.equal(denied.decision, 'deny');
  }

  const manageRead = evaluateAgentToolPermission({
    toolName: 'github_repo_manage',
    args: { action: 'read_file', repo: 'mwar-ru/other-repo', path: 'README.md' },
    permissions: perms,
    policy: 'plan',
  });
  assert.equal(manageRead.decision, 'allow');
});

test('watchAutoRerunTransientCi applies ONLY in watch mode and leaves build/auto/plan untouched', () => {
  const askPerms = createDefaultProjectPermissions(false);
  const autoPushPerms = { ...askPerms, githubWrite: 'allow' as const };

  // Watch with option OFF (default): blocked as before
  const watchOff = evaluateAgentToolPermission({
    toolName: 'git_ci_rerun_failed',
    args: { run_id: 52349962269 },
    permissions: autoPushPerms,
    watchAutoRerunTransientCi: false,
    policy: 'watch',
  });
  assert.equal(watchOff.decision, 'deny');

  // Watch with option ON: allowed ONLY for rerun_failed_jobs
  const watchOn = evaluateAgentToolPermission({
    toolName: 'git_ci_rerun_failed',
    args: { run_id: 52349962269 },
    permissions: askPerms,
    watchAutoRerunTransientCi: true,
    policy: 'watch',
  });
  assert.equal(watchOn.decision, 'allow');

  const watchManageOn = evaluateAgentToolPermission({
    toolName: 'github_repo_manage',
    args: { action: 'rerun_failed_jobs', run_id: 52349962269 },
    permissions: askPerms,
    watchAutoRerunTransientCi: true,
    policy: 'watch',
  });
  assert.equal(watchManageOn.decision, 'allow');

  // Watch with option ON still blocks normal writes like git_push
  const watchPushStillBlocked = evaluateAgentToolPermission({
    toolName: 'git_push',
    args: {},
    permissions: autoPushPerms,
    watchAutoRerunTransientCi: true,
    policy: 'watch',
  });
  assert.equal(watchPushStillBlocked.decision, 'deny');

  // Plan stays blocked even if watchAutoRerunTransientCi is true
  const planBlocked = evaluateAgentToolPermission({
    toolName: 'git_ci_rerun_failed',
    args: { run_id: 52349962269 },
    permissions: applyProjectPermissionPreset('full_control'),
    watchAutoRerunTransientCi: true,
    policy: 'plan',
  });
  assert.equal(planBlocked.decision, 'deny');

  // Build mode ignores watchAutoRerunTransientCi completely and follows normal githubWrite
  const buildWithAutoPushWatchOff = evaluateAgentToolPermission({
    toolName: 'git_ci_rerun_failed',
    args: { run_id: 52349962269 },
    permissions: autoPushPerms,
    watchAutoRerunTransientCi: false,
    policy: 'build',
  });
  assert.equal(buildWithAutoPushWatchOff.decision, 'allow');

  const buildWithAskWatchOn = evaluateAgentToolPermission({
    toolName: 'git_ci_rerun_failed',
    args: { run_id: 52349962269 },
    permissions: askPerms,
    watchAutoRerunTransientCi: true,
    policy: 'build',
  });
  assert.equal(buildWithAskWatchOn.decision, 'ask');
});



