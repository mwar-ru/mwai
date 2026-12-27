import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProjectFileTree,
  ensureIsoTimestamp,
  extractTimestampFromMessageId,
  formatMessageTimestampFull,
  formatMessageTimestampLabel,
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
  assert.equal(ui.createdAt, '2026-12-20T10:00:00.000Z');
  assert.equal(ui.updatedAt, '2026-12-20T10:05:00.000Z');
  assert.equal(ui.messages[0].createdAt, '2026-12-20T10:05:00.000Z');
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

test('ISO timestamps survive load/save roundtrip without being overwritten by current time', () => {
  const olderIso = '2026-03-14T08:15:30.000Z';
  const newerIso = '2026-03-16T19:42:00.000Z';
  const loaded = mapRustChatToUi({
    id: 'chat-iso',
    title: 'История',
    auto_titled: false,
    system_prompt: '',
    storage_file: '/shared/chats/chat-iso.json',
    created_at: olderIso,
    updated_at: newerIso,
    messages: [
      {
        id: 'u-1',
        role: 'user',
        content: 'Первое сообщение',
        thinking: null,
        in_context: true,
        temporary_context: false,
        is_system_trigger: false,
        step_number: null,
        step_issue_label: null,
        created_at: olderIso,
      },
      {
        id: 'a-2',
        role: 'assistant',
        content: 'Второй ответ',
        thinking: null,
        in_context: true,
        temporary_context: false,
        is_system_trigger: false,
        step_number: null,
        step_issue_label: null,
        created_at: newerIso,
      },
    ],
  });

  const savedBack = mapUiChatToRust(loaded);
  assert.equal(savedBack.created_at, olderIso);
  assert.equal(savedBack.updated_at, newerIso);
  assert.equal(savedBack.messages[0].created_at, olderIso);
  assert.equal(savedBack.messages[1].created_at, newerIso);

  // If createdAt is omitted on the UI chat, earliest message timestamp is preserved
  const { createdAt: _omit, ...withoutCreatedAt } = loaded;
  void _omit;
  const savedWithoutCreatedAt = mapUiChatToRust(withoutCreatedAt);
  assert.equal(savedWithoutCreatedAt.created_at, olderIso);
});

test('extractTimestampFromMessageId recovers real epoch timestamps for legacy bare HH:MM entries', () => {
  const realIso = '2026-05-10T11:22:33.000Z';
  const ms = Date.parse(realIso);
  assert.equal(extractTimestampFromMessageId(`u-${ms}`), realIso);
  assert.equal(extractTimestampFromMessageId(`a-${ms}-2`), realIso);
  assert.equal(extractTimestampFromMessageId('u-short'), null);
  assert.equal(ensureIsoTimestamp('09:41', `sys-${ms}-watch`), realIso);
});

test('formatMessageTimestampLabel and formatMessageTimestampFull render chronology cleanly', () => {
  const now = new Date(2026, 11, 24, 15, 30, 0);
  const sameDay = new Date(2026, 11, 24, 9, 5, 0).toISOString();
  const earlierDay = new Date(2026, 10, 3, 21, 14, 0).toISOString();
  const prevYear = new Date(2025, 0, 7, 4, 8, 9).toISOString();

  assert.equal(formatMessageTimestampLabel(sameDay, now), '09:05');
  assert.equal(formatMessageTimestampLabel(earlierDay, now), '03.11 21:14');
  assert.equal(formatMessageTimestampLabel(prevYear, now), '07.01.25 04:08');
  assert.equal(formatMessageTimestampLabel('12:34', now), '12:34');
  assert.equal(formatMessageTimestampFull(prevYear), '07.01.2025 04:08:09');
  assert.equal(formatMessageTimestampFull('12:34'), '12:34');
});

test('mapRustProjectToUi self-heals stuck running tool calls loaded from disk', () => {
  const proj = mapRustProjectToUi({
    id: 'p-heal',
    name: 'chatter',
    root_path: '/work/chatter',
    git_dir_override: null,
    policy: 'plan',
    has_agents_md: true,
    preview_running: false,
    messages: [
      {
        id: 'step-48',
        role: 'assistant',
        content: 'Повторяю чтения в корректном формате',
        thinking: null,
        in_context: true,
        temporary_context: false,
        is_system_trigger: false,
        step_number: 48,
        step_issue_label: null,
        created_at: '2026-12-27T17:12:56.000Z',
        tool_calls: [
          {
            id: 'tc-48-1',
            tool_name: 'project_read_file',
            timestamp: '17:12:56',
            status: 'running',
            summary: 'Выполняется project_read_file…',
            args_preview: '{"path":"Tests/test_get_chatter_channels.py"}',
          },
        ],
      },
      {
        id: 'step-49',
        role: 'assistant',
        content: '',
        thinking: null,
        in_context: true,
        temporary_context: false,
        is_system_trigger: false,
        step_number: 49,
        step_issue_label: null,
        created_at: '2026-12-27T17:13:10.000Z',
        tool_calls: [
          {
            id: 'tc-49-1',
            tool_name: 'project_read_file',
            timestamp: '17:13:10',
            status: 'ok',
            summary: 'Прочитан файл',
            args_preview: '{}',
            output_text: 'ok',
            duration_ms: 1,
          },
        ],
      },
    ],
  });

  assert.equal(proj.messages[0].toolCalls?.[0].status, 'blocked');
  assert.equal(proj.messages[0].toolCalls?.[0].summary, 'Не завершено (прошлая сессия)');
  assert.equal(proj.messages[0].toolCalls?.[0].outputText, 'Не завершено (прошлая сессия)');
  assert.equal(proj.messages[1].toolCalls?.[0].status, 'ok');
  assert.equal(proj.messages[1].toolCalls?.[0].outputText, 'ok');
});
