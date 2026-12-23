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
