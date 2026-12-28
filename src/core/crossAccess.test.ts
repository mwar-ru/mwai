import assert from 'node:assert/strict';
import test from 'node:test';
import type { ProjectSession } from '../types/mwai';
import {
  createDefaultCrossAccessConfig,
  createProjectManagerCrossAccessConfig,
  evaluateCrossProjectToolAccess,
  evaluateRemoteRepoAccess,
  filterReposByCrossAccess,
  formatCrossAccessForPrompt,
  listAccessibleCrossProjects,
  normalizeCrossAccessConfig,
  resolveTargetProjectFromArgs,
} from './crossAccess';
import { executePreviewCrossProjectTool, shouldGlobIncludeDirs } from './crossAccessRuntime';

function makeProject(overrides: Partial<ProjectSession>): ProjectSession {
  return {
    id: overrides.id ?? 'proj-1',
    name: overrides.name ?? 'Alpha',
    rootPath: overrides.rootPath ?? 'C:\\Projects\\Alpha',
    remoteRepo: overrides.remoteRepo,
    gitBranch: overrides.gitBranch ?? 'main',
    policy: overrides.policy ?? 'auto',
    crossAccess: overrides.crossAccess,
    hasAgentsMd: false,
    agentsFilesCount: 0,
    previewRunning: false,
    previewHtml: '',
    files: overrides.files ?? [],
    messages: [],
    approvals: [],
    ptyLines: [],
  };
}

test('default cross-access allows reading other projects & remote repos, blocks writes regardless of Auto/Build mode', () => {
  const projA = makeProject({ id: 'a', name: 'AppA', policy: 'auto', remoteRepo: 'mwar-ru/app-a' });
  const projB = makeProject({ id: 'b', name: 'AppB', policy: 'build', remoteRepo: 'mwar-ru/app-b' });

  const cfg = normalizeCrossAccessConfig(projA.crossAccess);
  assert.deepEqual(cfg, createDefaultCrossAccessConfig());

  // Reading another project is allowed by default
  const readOther = evaluateCrossProjectToolAccess({
    currentProject: projA,
    targetProject: projB,
    toolName: 'project_read_file',
    args: { path: 'src/index.ts' },
  });
  assert.equal(readOther.allowed, true);
  assert.equal(readOther.isCrossProject, true);
  assert.equal(readOther.readOnlyEnforced, true);

  // Listing git branches/remotes on another project is read-only & allowed
  const readGitBranch = evaluateCrossProjectToolAccess({
    currentProject: projA,
    targetProject: projB,
    toolName: 'git_branch',
    args: { action: 'list' },
  });
  assert.equal(readGitBranch.allowed, true);

  // Mutating another project in Auto/Build is BLOCKED by default!
  for (const policy of ['auto', 'build', 'plan', 'watch'] as const) {
    const cur = { ...projA, policy };
    const writeOther = evaluateCrossProjectToolAccess({
      currentProject: cur,
      targetProject: projB,
      toolName: 'project_write_file',
      args: { path: 'src/x.ts', content: '123' },
    });
    assert.equal(writeOther.allowed, false);
    assert.equal(writeOther.isCrossProject, true);

    const shellOther = evaluateCrossProjectToolAccess({
      currentProject: cur,
      targetProject: projB,
      toolName: 'project_run_command',
      args: { command: 'npm test' },
    });
    assert.equal(shellOther.allowed, false);
  }

  // Own project writes are allowed in Auto
  const writeOwn = evaluateCrossProjectToolAccess({
    currentProject: projA,
    targetProject: projA,
    toolName: 'project_write_file',
    args: { path: 'src/x.ts', content: '123' },
  });
  assert.equal(writeOwn.allowed, true);
  assert.equal(writeOwn.isCrossProject, false);
});

test('Project Manager mode allows cross-project edits only for selected/all projects and still blocks Plan/Watch', () => {
  const projB = makeProject({ id: 'b', name: 'AppB' });
  const projC = makeProject({ id: 'c', name: 'AppC' });

  const managerSelected = makeProject({
    id: 'mgr',
    name: 'Manager',
    rootPath: '',
    policy: 'auto',
    crossAccess: createProjectManagerCrossAccessConfig({
      projectsScope: 'selected',
      allowedProjectIds: ['b'],
      projectsMode: 'read_write',
    }),
  });

  // Allowed to write to selected projB
  const editB = evaluateCrossProjectToolAccess({
    currentProject: managerSelected,
    targetProject: projB,
    toolName: 'project_edit_file',
  });
  assert.equal(editB.allowed, true);
  assert.equal(editB.readOnlyEnforced, false);

  // Blocked from reading OR writing unselected projC
  const readC = evaluateCrossProjectToolAccess({
    currentProject: managerSelected,
    targetProject: projC,
    toolName: 'project_read_file',
  });
  assert.equal(readC.allowed, false);

  // Switch manager to Plan policy -> writes blocked even with read_write config
  const planManager = { ...managerSelected, policy: 'plan' as const };
  const editBInPlan = evaluateCrossProjectToolAccess({
    currentProject: planManager,
    targetProject: projB,
    toolName: 'project_edit_file',
  });
  assert.equal(editBInPlan.allowed, false);
});

test('remote repo token access is read-only by default, respects selected list and read_write toggle', () => {
  const projA = makeProject({
    id: 'a',
    name: 'AppA',
    policy: 'auto',
    remoteRepo: 'mwar-ru/mwai',
  });

  // Read any remote repo by default
  const readOtherRepo = evaluateRemoteRepoAccess({
    currentProject: projA,
    requestedRepo: 'mwar-ru/mwTasky',
    toolName: 'remote_repo_read_file',
  });
  assert.equal(readOtherRepo.allowed, true);
  assert.equal(readOtherRepo.isCrossRepo, true);
  assert.equal(readOtherRepo.readOnlyEnforced, true);

  // Mutating another remote repo is blocked by default even in Auto mode
  const issueOtherRepo = evaluateRemoteRepoAccess({
    currentProject: projA,
    requestedRepo: 'mwar-ru/mwTasky',
    toolName: 'github_repo_manage',
    args: { action: 'create_issue', repo: 'mwar-ru/mwTasky' },
  });
  assert.equal(issueOtherRepo.allowed, false);

  // Mutating own remoteRepo is not blocked by cross-repo guard
  const issueOwnRepo = evaluateRemoteRepoAccess({
    currentProject: projA,
    requestedRepo: 'mwar-ru/mwai',
    toolName: 'github_repo_manage',
    args: { action: 'create_issue', repo: 'mwar-ru/mwai' },
  });
  assert.equal(issueOwnRepo.allowed, true);
  assert.equal(issueOwnRepo.isCrossRepo, false);

  // Manager with selected repos + read_write
  const mgr = makeProject({
    id: 'mgr',
    name: 'Manager',
    policy: 'build',
    crossAccess: createProjectManagerCrossAccessConfig({
      remoteReposEnabled: true,
      remoteReposScope: 'selected',
      allowedRemoteRepos: ['https://github.com/mwar-ru/mwTasky.git'],
      remoteReposMode: 'read_write',
    }),
  });

  assert.equal(
    evaluateRemoteRepoAccess({
      currentProject: mgr,
      requestedRepo: 'mwar-ru/mwTasky',
      toolName: 'github_repo_manage',
      args: { action: 'create_issue' },
    }).allowed,
    true,
  );
  assert.equal(
    evaluateRemoteRepoAccess({
      currentProject: mgr,
      requestedRepo: 'mwar-ru/secret-other',
      toolName: 'remote_repo_read_file',
    }).allowed,
    false,
  );

  const filtered = filterReposByCrossAccess(
    [
      {
        fullName: 'mwar-ru/mwTasky',
        name: 'mwTasky',
        owner: 'mwar-ru',
        htmlUrl: 'https://github.com/mwar-ru/mwTasky',
        isPrivate: true,
        defaultBranch: 'main',
      },
      {
        fullName: 'mwar-ru/other',
        name: 'other',
        owner: 'mwar-ru',
        htmlUrl: 'https://github.com/mwar-ru/other',
        isPrivate: false,
        defaultBranch: 'main',
      },
    ],
    mgr,
  );
  assert.deepEqual(filtered.map((r) => r.fullName), ['mwar-ru/mwTasky']);
});

test('resolveTargetProjectFromArgs matches by id, name, or repo and reports missing explicit targets safely', () => {
  const projA = makeProject({ id: 'a', name: 'mwai', remoteRepo: 'mwar-ru/mwai' });
  const projB = makeProject({ id: 'b', name: 'mwTasky', remoteRepo: 'mwar-ru/mwTasky' });
  const all = [projA, projB];

  assert.equal(
    resolveTargetProjectFromArgs({ args: {}, currentProject: projA, allProjects: all }).targetProject?.id,
    'a',
  );
  assert.equal(
    resolveTargetProjectFromArgs({ args: { project: 'mwtasky' }, currentProject: projA, allProjects: all })
      .targetProject?.id,
    'b',
  );
  assert.equal(
    resolveTargetProjectFromArgs({
      args: { project: 'mwar-ru/mwTasky' },
      currentProject: projA,
      allProjects: all,
    }).targetProject?.id,
    'b',
  );

  const missing = resolveTargetProjectFromArgs({
    args: { project: 'nonexistent-repo' },
    currentProject: projA,
    allProjects: all,
  });
  assert.equal(missing.targetProject, null);
  assert.ok(missing.error?.includes('не найден'));
});

test('listAccessibleCrossProjects and formatCrossAccessForPrompt summarize scopes cleanly', () => {
  const projA = makeProject({ id: 'a', name: 'mwai', policy: 'auto' });
  const projB = makeProject({ id: 'b', name: 'mwTasky', remoteRepo: 'mwar-ru/mwTasky' });
  const accessible = listAccessibleCrossProjects(projA, [projA, projB]);
  assert.equal(accessible.length, 1);
  assert.equal(accessible[0].effectiveMode, 'read');

  const prompt = formatCrossAccessForPrompt({
    currentProject: projA,
    allProjects: [projA, projB],
    gitTokenConfigured: true,
  });
  assert.match(prompt, /ТОЛЬКО ЧТЕНИЕ/);
  assert.match(prompt, /mwTasky/);
  assert.match(prompt, /remote_repo_read_file/);
});

test('project_list_files and project_glob expose empty directories cleanly', () => {
  const proj = makeProject({
    id: 'p-dirs',
    name: 'PyProj',
    files: [
      {
        path: 'PyScripts',
        name: 'PyScripts',
        kind: 'dir',
        children: [
          {
            path: 'PyScripts/Private',
            name: 'Private',
            kind: 'dir',
            children: [
              { path: 'PyScripts/Private/EmptyDir', name: 'EmptyDir', kind: 'dir', children: [] },
              { path: 'PyScripts/Private/run.py', name: 'run.py', kind: 'file', content: 'print(1)' },
            ],
          },
        ],
      },
    ],
  });

  const listedSubdir = executePreviewCrossProjectTool({
    targetProject: proj,
    toolName: 'project_list_files',
    args: { path: 'PyScripts/Private' },
  });
  assert.equal(listedSubdir.status, 'ok');
  assert.match(listedSubdir.output, /\[dir\] PyScripts\/Private\/EmptyDir/);
  assert.match(listedSubdir.output, /\[file\] PyScripts\/Private\/run\.py/);

  const listedEmpty = executePreviewCrossProjectTool({
    targetProject: proj,
    toolName: 'project_list_files',
    args: { path: 'PyScripts/Private/EmptyDir' },
  });
  assert.equal(listedEmpty.status, 'ok');
  assert.match(listedEmpty.output, /существует, но пуст/);

  const globAll = executePreviewCrossProjectTool({
    targetProject: proj,
    toolName: 'project_glob',
    args: { pattern: 'PyScripts/Private/*' },
  });
  assert.equal(globAll.status, 'ok');
  assert.deepEqual(globAll.output.split('\n'), [
    'PyScripts/Private/EmptyDir/',
    'PyScripts/Private/run.py',
  ]);

  const globTrailingSlash = executePreviewCrossProjectTool({
    targetProject: proj,
    toolName: 'project_glob',
    args: { pattern: 'PyScripts/Private/' },
  });
  assert.deepEqual(globTrailingSlash.output.split('\n'), [
    'PyScripts/Private/EmptyDir/',
    'PyScripts/Private/run.py',
  ]);

  const globPyOnly = executePreviewCrossProjectTool({
    targetProject: proj,
    toolName: 'project_glob',
    args: { pattern: 'PyScripts/Private/*.py' },
  });
  assert.deepEqual(globPyOnly.output.split('\n'), ['PyScripts/Private/run.py']);

  assert.equal(shouldGlobIncludeDirs('PyScripts/Private/*'), true);
  assert.equal(shouldGlobIncludeDirs('PyScripts/Private/*.py'), false);
  assert.equal(shouldGlobIncludeDirs('PyScripts/Private/*.py', true), true);
  assert.equal(shouldGlobIncludeDirs('PyScripts/Private/*', false), false);
});
