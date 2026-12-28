import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  assessShellCommand,
  filterPsReadLineNoise,
  resolveLocalShellToolMode,
  shouldCollapseShellOutput,
  simulatePreviewShellCommand,
  stripAnsiCodes,
} from './shellGuard';
import { applyProjectPermissionPreset } from './projectPermissions';
import { SEED_PROJECTS } from '../data/seedData';

describe('stripAnsiCodes', () => {
  it('strips CSI color codes, OSC titles, and normalizes line breaks', () => {
    const raw = '\u001b]0;mwai-shell\u0007\u001b[32m✓ Finished\u001b[0m\r\n\u001b[1;34mmain\u001b[0m\r';
    assert.equal(stripAnsiCodes(raw), '✓ Finished\nmain');
  });
});

describe('filterPsReadLineNoise', () => {
  it('removes PSReadLine redirected-handle errors while keeping real command output', () => {
    const raw = [
      'AI Server уже запущен -> http://localhost:8080',
      'Set-PSReadLineOption: C:\\Users\\test\\Documents\\PowerShell\\Microsoft.PowerShell_profile.ps1:7',
      'Line |',
      '   7 |  Set-PSReadLineOption -PredictionViewStyle ListView',
      '     |  ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
      '     | Неверный дескриптор.',
      'Готово.',
    ].join('\r\n');
    assert.equal(
      filterPsReadLineNoise(raw),
      'AI Server уже запущен -> http://localhost:8080\nГотово.',
    );
  });
});

describe('shouldCollapseShellOutput', () => {
  it('keeps short single/double-line outputs inline and collapses large outputs', () => {
    assert.equal(shouldCollapseShellOutput(''), false);
    assert.equal(shouldCollapseShellOutput('AI Server уже запущен -> http://localhost:8080'), false);
    assert.equal(shouldCollapseShellOutput('line1\nline2\nline3'), false);
    assert.equal(shouldCollapseShellOutput('line1\nline2\nline3\nline4'), true);
    assert.equal(shouldCollapseShellOutput('a'.repeat(221)), true);
  });
});

describe('assessShellCommand', () => {
  it('blocks all agent shell commands in Plan mode', () => {
    const res = assessShellCommand('git status', {
      policy: 'plan',
      allowLocalShellTool: true,
      source: 'agent',
    });
    assert.equal(res.decision, 'block');
  });

  it('blocks agent shell commands when opt-in allowLocalShellTool is disabled', () => {
    const res = assessShellCommand('cargo check', {
      policy: 'build',
      allowLocalShellTool: false,
      source: 'agent',
    });
    assert.equal(res.decision, 'block');
  });

  it('allows read-only / verification commands for agent when opt-in is enabled', () => {
    const res = assessShellCommand('cargo check', {
      policy: 'auto',
      allowLocalShellTool: true,
      source: 'agent',
    });
    assert.equal(res.decision, 'allow');
  });

  it('requires danger approval for destructive RepoBoundaryLock commands', () => {
    for (const cmd of [
      'git push --force origin main',
      'git reset --hard HEAD~1',
      'rm -rf ./src',
      'git clean -fd',
    ]) {
      const res = assessShellCommand(cmd, {
        policy: 'build',
        allowLocalShellTool: true,
        source: 'pty',
      });
      assert.equal(res.decision, 'approval', `expected approval for ${cmd}`);
      assert.equal(res.severity, 'danger', `expected danger severity for ${cmd}`);
    }
  });

  it('requires warning approval for git push even in build mode', () => {
    const res = assessShellCommand('git push origin main', {
      policy: 'build',
      allowLocalShellTool: true,
      source: 'pty',
    });
    assert.equal(res.decision, 'approval');
    assert.equal(res.severity, 'amber');
  });

  it('asks approval for mutating agent commands in Auto mode, allows them in Build mode', () => {
    const autoRes = assessShellCommand('git commit -m "wip"', {
      policy: 'auto',
      allowLocalShellTool: true,
      source: 'agent',
    });
    assert.equal(autoRes.decision, 'approval');

    const buildRes = assessShellCommand('git commit -m "wip"', {
      policy: 'build',
      allowLocalShellTool: true,
      source: 'agent',
    });
    assert.equal(buildRes.decision, 'allow');
  });
});

describe('simulatePreviewShellCommand', () => {
  it('handles clear, pwd, ls, and echo deterministically', () => {
    const proj = SEED_PROJECTS[0];
    assert.equal(simulatePreviewShellCommand('clear', proj).clear, true);
    assert.deepEqual(simulatePreviewShellCommand('pwd', proj).lines, [proj.rootPath]);
    assert.deepEqual(simulatePreviewShellCommand('echo "hello mwai"', proj).lines, ['hello mwai']);
    assert.ok(simulatePreviewShellCommand('ls', proj).lines[0].length > 0);
  });
});

describe('localShellToolMode (off / ask / auto)', () => {
  it('resolves explicit modes and falls back cleanly for legacy boolean configs', () => {
    assert.equal(resolveLocalShellToolMode({ allowLocalShellTool: false }), 'off');
    assert.equal(resolveLocalShellToolMode({ allowLocalShellTool: true }), 'ask');
    assert.equal(
      resolveLocalShellToolMode({ allowLocalShellTool: true, localShellToolMode: 'auto' }),
      'auto',
    );
    assert.equal(
      resolveLocalShellToolMode({ allowLocalShellTool: true, localShellToolMode: 'off' }),
      'off',
    );
  });

  it('strictly blocks agent shell in off mode even when project permissions allow everything', () => {
    const res = assessShellCommand('npm test', {
      policy: 'build',
      allowLocalShellTool: true,
      localShellToolMode: 'off',
      source: 'agent',
      permissions: applyProjectPermissionPreset('full_control'),
    });
    assert.equal(res.decision, 'block');
    assert.match(res.workaroundHint ?? '', /итоговый отчёт/i);
  });

  it('asks confirmation in ask mode even when project permissions are full_control, while respecting project deny', () => {
    const askRes = assessShellCommand('npm test', {
      policy: 'build',
      allowLocalShellTool: true,
      localShellToolMode: 'ask',
      source: 'agent',
      permissions: applyProjectPermissionPreset('full_control'),
    });
    assert.equal(askRes.decision, 'approval');

    const denyRes = assessShellCommand('npm test', {
      policy: 'build',
      allowLocalShellTool: true,
      localShellToolMode: 'ask',
      source: 'agent',
      permissions: applyProjectPermissionPreset('restricted'),
    });
    assert.equal(denyRes.decision, 'block');
  });

  it('runs safe commands automatically in auto mode while keeping danger/boundary/project deny guards', () => {
    const allowRes = assessShellCommand('npm test', {
      policy: 'auto',
      allowLocalShellTool: true,
      localShellToolMode: 'auto',
      source: 'agent',
      permissions: applyProjectPermissionPreset('ask_default'),
    });
    assert.equal(allowRes.decision, 'allow');

    const pushRes = assessShellCommand('git push origin main', {
      policy: 'build',
      allowLocalShellTool: true,
      localShellToolMode: 'auto',
      source: 'agent',
      permissions: applyProjectPermissionPreset('ask_default'),
    });
    assert.equal(pushRes.decision, 'approval');

    const denyRes = assessShellCommand('npm test', {
      policy: 'build',
      allowLocalShellTool: true,
      localShellToolMode: 'auto',
      source: 'agent',
      permissions: applyProjectPermissionPreset('restricted'),
    });
    assert.equal(denyRes.decision, 'block');
  });
});
