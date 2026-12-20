import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProjectFileTree,
  ensureIsoTimestamp,
  mapRustChatToUi,
  mapRustProjectToUi,
  mapUiChatToRust,
  mapUiMessagesToRust,
  mergeProjectsOnHydration,
} from './persistence';

test('mapUiChatToRust strips placeholder <AppData> storage paths and guarantees valid ISO timestamps', () => {
  const rust = mapUiChatToRust({
    id: 'chat-1',
    title: 'Тестовый чат',
    autoTitled: false,
    systemPrompt: 'sys',
    storageFile: '<AppData>/mwai/chats/chat-1.json',
    updatedAt: '09:42',
    messages: [
      {
        id: 'm1',
        role: 'user',
        content: 'Привет',
        createdAt: '09:41',
        inContext: true,
        temporaryContext: false,
      },
    ],
  });

  assert.equal(rust.storage_file, '');
  assert.ok(!Number.isNaN(Date.parse(rust.updated_at)));
  assert.ok(!Number.isNaN(Date.parse(rust.messages[0].created_at)));
  assert.equal(rust.messages[0].in_context, true);
  assert.equal(rust.auto_titled, false);
});

test('mapRustChatToUi converts snake_case payload cleanly', () => {
  const ui = mapRustChatToUi({
    id: 'chat-9',
    title: 'Диск',
    auto_titled: true,
    system_prompt: '',
    storage_file: '/home/user/.local/share/mwai/chats/chat-9.json',
    created_at: '2026-12-20T10:00:00Z',
    updated_at: '2026-12-20T10:05:00Z',
    messages: [
      {
        id: 'msg-1',
        role: 'assistant',
        content: 'Ответ',
        thinking: 'Мысль',
        in_context: true,
        temporary_context: false,
        is_system_trigger: false,
        step_number: 2,
        step_issue_label: null,
        created_at: '2026-12-20T10:05:00Z',
      },
    ],
  });

  assert.equal(ui.autoTitled, true);
  assert.equal(ui.messages[0].thinking, 'Мысль');
  assert.equal(ui.messages[0].stepNumber, 2);
  assert.ok(/^\d{2}:\d{2}$/.test(ui.updatedAt));
});

test('buildProjectFileTree nests directories and sorts folders before files', () => {
  const tree = buildProjectFileTree([
    { path: 'README.md', name: 'README.md', kind: 'file', size_bytes: 120 },
    { path: 'src/core/app.ts', name: 'app.ts', kind: 'file', size_bytes: 400 },
    { path: 'src', name: 'src', kind: 'dir', size_bytes: 0 },
    { path: 'Cargo.toml', name: 'Cargo.toml', kind: 'file', size_bytes: 90 },
  ]);

  assert.equal(tree[0].kind, 'dir');
  assert.equal(tree[0].name, 'src');
  assert.equal(tree[0].children?.[0].name, 'core');
  assert.equal(tree[0].children?.[0].children?.[0].language, 'tsx');
  assert.equal(tree[1].name, 'Cargo.toml');
  assert.equal(tree[2].name, 'README.md');
});

test('mapRustProjectToUi escapes HTML in preview and preserves git override', () => {
  const proj = mapRustProjectToUi({
    id: 'p1',
    name: 'mwai <demo>',
    root_path: '/work/mwai',
    git_dir_override: '/git/mwai.git',
    policy: 'plan',
    has_agents_md: true,
    preview_running: false,
  });

  assert.equal(proj.gitDirOverride, '/git/mwai.git');
  assert.equal(proj.hasAgentsMd, true);
  assert.ok(proj.previewHtml.includes('mwai &lt;demo&gt;'));
  assert.ok(!Number.isNaN(Date.parse(ensureIsoTimestamp('invalid'))));
});

test('mapUiMessagesToRust and mapRustProjectToUi round-trip tool calls and project history', () => {
  const rustMessages = mapUiMessagesToRust([
    {
      id: 'm-agent-1',
      role: 'assistant',
      model: 'qwen3-coder',
      providerId: 'llama-swap',
      tokensUsed: 512,
      tokPerSec: 84.5,
      content: 'Проверено',
      createdAt: '12:00',
      inContext: true,
      temporaryContext: false,
      stepNumber: 3,
      toolCalls: [
        {
          id: 'tc-99',
          toolName: 'project_read_file',
          timestamp: '12:00:01',
          status: 'ok',
          summary: 'Прочитан файл main.dart',
          argsPreview: '{"path": "lib/main.dart"}',
          argsText: '{\n  "path": "lib/main.dart"\n}',
          outputText: 'void main() {}',
          durationMs: 28,
        },
      ],
    },
  ]);

  const proj = mapRustProjectToUi({
    id: 'p-save',
    name: 'mwttt',
    root_path: '/work/mwttt',
    git_dir_override: null,
    policy: 'auto',
    has_agents_md: true,
    preview_running: false,
    messages: rustMessages,
  });

  assert.equal(proj.messages.length, 1);
  assert.equal(proj.messages[0].model, 'qwen3-coder');
  assert.equal(proj.messages[0].tokensUsed, 512);
  assert.equal(proj.messages[0].toolCalls?.[0].argsText, '{\n  "path": "lib/main.dart"\n}');
  assert.equal(proj.messages[0].toolCalls?.[0].outputText, 'void main() {}');
  assert.equal(proj.messages[0].toolCalls?.[0].durationMs, 28);
});

test('mergeProjectsOnHydration preserves local project history when backend project has empty messages', () => {
  const localProj = mapRustProjectToUi({
    id: 'local-p',
    name: 'mwttt',
    root_path: '/work/mwttt',
    git_dir_override: null,
    policy: 'auto',
    has_agents_md: false,
    preview_running: false,
    messages: [],
  });
  localProj.messages = [
    {
      id: 'saved-1',
      role: 'user',
      content: 'Сохранённый запрос',
      createdAt: '10:00',
      inContext: true,
      temporaryContext: false,
    },
  ];
  const remoteEmpty = mapRustProjectToUi({
    id: 'remote-p',
    name: 'mwttt',
    root_path: '/work/mwttt',
    git_dir_override: null,
    policy: 'build',
    has_agents_md: true,
    preview_running: false,
    messages: [],
  });

  const merged = mergeProjectsOnHydration([remoteEmpty], [localProj]);
  assert.equal(merged[0].id, 'remote-p');
  assert.equal(merged[0].messages.length, 1);
  assert.equal(merged[0].messages[0].content, 'Сохранённый запрос');
});

