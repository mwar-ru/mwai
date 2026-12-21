import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRuntimeContextSummary } from './runtimeContext';

test('buildRuntimeContextSummary formats local date, time, device, and capabilities', () => {
  const fixed = new Date(2026, 11, 21, 17, 25, 0); // 2026-12-21 17:25 local
  const summary = buildRuntimeContextSummary({
    now: fixed,
    platform: 'windows',
    isTauri: true,
    viewportWidth: 1920,
    viewportHeight: 1080,
    mode: 'chat',
    appVersion: '0.3.0',
    webSearchEnabled: true,
    allowLocalShellTool: true,
    mcpServers: [
      {
        id: 'tasky',
        name: 'Tasky',
        transport: 'http_sse',
        target: 'https://api.tasky.online/mcp',
        enabled: true,
        learnedNotes: 'Таск-менеджер команды',
      },
      {
        id: 'off',
        name: 'DisabledMCP',
        transport: 'stdio',
        target: 'npx foo',
        enabled: false,
      },
    ],
    toolsByServer: {
      tasky: [{ name: 'list_tasks', description: 'List tasks' }],
    },
  });

  assert.equal(summary.currentDate, '2026-12-21');
  assert.match(summary.currentDateTime, /2026-12-21/);
  assert.match(summary.currentDateTime, /17:25/);
  assert.match(summary.currentDateTime, /UTC[+-]\d{2}:\d{2}/);
  assert.match(summary.deviceInfo, /Windows \(Desktop\)/);
  assert.match(summary.deviceInfo, /1920×1080/);
  assert.match(summary.deviceInfo, /mwai v0\.3\.0/);
  assert.match(summary.envCapabilities, /веб-поиск: включён/);
  assert.match(summary.envCapabilities, /Tasky \(1 инстр\.\)/);
  assert.doesNotMatch(summary.envCapabilities, /DisabledMCP/);
});

test('buildRuntimeContextSummary marks local shell unavailable on Android', () => {
  const summary = buildRuntimeContextSummary({
    platform: 'android',
    isTauri: true,
    mode: 'agent',
    webSearchEnabled: false,
    allowLocalShellTool: true,
    mcpServers: [],
    toolsByServer: {},
  });

  assert.match(summary.deviceInfo, /Android \(Mobile\)/);
  assert.match(summary.envCapabilities, /локальный shell\/PTY: недоступен на Android/);
  assert.match(summary.envCapabilities, /веб-поиск: выключен/);
});
