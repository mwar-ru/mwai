import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRawAssistantMessageText,
  isSafeHttpUrl,
  parseAssistantPayload,
  parseMarkdownBlocks,
  recoverJsonObject,
  stripToolCallMarkup,
  tokenizeInline,
} from './parser';

test('recoverJsonObject repairs unescaped Windows paths and trailing text', () => {
  const raw = '{"name":"project_read_file","arguments":{"path":"C:\\Users\\dev\\sample-app\\Cargo.toml"}} extra trailing note';
  const obj = recoverJsonObject(raw);
  assert.ok(obj);
  assert.equal(obj.name, 'project_read_file');
  const args = obj.arguments as Record<string, unknown>;
  assert.equal(args.path, 'C:\\Users\\dev\\sample-app\\Cargo.toml');
});

test('parseAssistantPayload extracts <think>, XML/BBCode tool calls, and strips empty <details>', () => {
  const input = `<think>Проверю конфигурацию</think>
<mcp_call>{"name":"project_read_file","arguments":{"path":"Cargo.toml"}}</mcp_call>
[mcp_call]{"name":"git_status","arguments":{}}[/mcp_call]
<details><summary>Empty</summary></details>
Готово!`;

  const parsed = parseAssistantPayload(input);
  assert.equal(parsed.thinking, 'Проверю конфигурацию');
  assert.equal(parsed.toolCalls.length, 2);
  assert.equal(parsed.toolCalls[0].name, 'project_read_file');
  assert.equal(parsed.toolCalls[1].name, 'git_status');
  assert.equal(parsed.visibleText, 'Готово!');

  const multiArgs = `<tool_call>{"name":"project_read_file","args":{"path":"a.dart"}}</tool_call>
<tool_call>{"name":"project_read_file","args":{"path":"b.dart"}}</tool_call>`;
  const multiParsed = parseAssistantPayload(multiArgs);
  assert.equal(multiParsed.toolCalls.length, 2);
  assert.deepEqual(multiParsed.toolCalls[0].arguments, { path: 'a.dart' });
  assert.deepEqual(multiParsed.toolCalls[1].arguments, { path: 'b.dart' });
});

test('parseAssistantPayload parses <function=...><parameter=...> and <invoke name=...> formats', () => {
  const raw = `Понял: с Steam видит контроллер, но input не проходит. Читаю код, где теряются события.
<function=plan_create>
<parameter=title>
Починить поток событий геймпада (Steam видит, но не реагирует)
</parameter>
<parameter=goal>
Найти в коде причину потери событий и выпустить 0.7.4
</parameter>
<parameter=steps>
[{"title": "Прочитать lib/gamepad_source.dart целиком"}, {"title": "Проверить main.dart"}]
</parameter>
<parameter=max_results>
15
</parameter>
<parameter=enabled>
true
</parameter>
</function>`;

  const parsed = parseAssistantPayload(raw);
  assert.equal(parsed.toolCalls.length, 1);
  assert.equal(parsed.toolCalls[0].name, 'plan_create');
  assert.equal(
    parsed.toolCalls[0].arguments.title,
    'Починить поток событий геймпада (Steam видит, но не реагирует)',
  );
  assert.ok(Array.isArray(parsed.toolCalls[0].arguments.steps));
  assert.equal((parsed.toolCalls[0].arguments.steps as unknown[]).length, 2);
  assert.equal(parsed.toolCalls[0].arguments.max_results, 15);
  assert.equal(parsed.toolCalls[0].arguments.enabled, true);
  assert.equal(
    parsed.visibleText,
    'Понял: с Steam видит контроллер, но input не проходит. Читаю код, где теряются события.',
  );

  const wrapped = `<tool_call><function=project_grep><parameter=pattern>gp\\.Gamepads</parameter><parameter=context_lines>3</parameter></function></tool_call>
<invoke name="git_status"></invoke>`;
  const wrappedParsed = parseAssistantPayload(wrapped);
  assert.equal(wrappedParsed.toolCalls.length, 2);
  assert.equal(wrappedParsed.toolCalls[0].name, 'project_grep');
  assert.equal(wrappedParsed.toolCalls[0].arguments.context_lines, 3);
  assert.equal(wrappedParsed.toolCalls[1].name, 'git_status');
  assert.equal(wrappedParsed.visibleText, '');

  const fenced = 'Проверяю:\n```tool_call\n{"name":"project_glob","args":{"pattern":"**/*.dart"}}\n```';
  const fencedParsed = parseAssistantPayload(fenced);
  assert.equal(fencedParsed.toolCalls.length, 1);
  assert.equal(fencedParsed.toolCalls[0].name, 'project_glob');
  assert.equal(fencedParsed.visibleText, 'Проверяю:');
});

test('stripToolCallMarkup removes raw/truncated tool tags while preserving prose and inline code', () => {
  const dirty = `UI-логика чистая. Используй \`<tool_call>\` для отладки.
<tool_call id="1">{"name":"project_grep","args":{"glob":"lib/main.dart"}}</tool_call>
<tool_call>{"name":"project_glob","args":{"pattern":"/mwtt`;
  assert.equal(
    stripToolCallMarkup(dirty),
    'UI-логика чистая. Используй `<tool_call>` для отладки.',
  );
  assert.equal(stripToolCallMarkup('Готово\n<function=plan_create><parameter=title>abc'), 'Готово');

  // Exact real-world sample: valid nested <tool_call><function=git_status></function></tool_call>
  // followed immediately by a truncated second <tool_call><function=git_log><parameter=limit>\n3\n</par
  const realWorldMixed = `Принял — проверю фактическое состояние и добью публикацию одним заходом.<tool_call>
<function=git_status>
</function>
</tool_call><tool_call>
<function=git_log>
<parameter=limit>
3
</par`;
  const mixedParsed = parseAssistantPayload(realWorldMixed);
  assert.equal(mixedParsed.toolCalls.length, 1);
  assert.equal(mixedParsed.toolCalls[0].name, 'git_status');
  assert.deepEqual(mixedParsed.toolCalls[0].arguments, {});
  assert.equal(
    mixedParsed.visibleText,
    'Принял — проверю фактическое состояние и добью публикацию одним заходом.',
  );

  // Self-closing & omitted </function> inside closed </tool_call>
  const relaxed = `<tool_call><function=git_status/></tool_call><tool_call><function=git_log><parameter=limit>5</parameter></tool_call>`;
  const relaxedParsed = parseAssistantPayload(relaxed);
  assert.equal(relaxedParsed.toolCalls.length, 2);
  assert.equal(relaxedParsed.toolCalls[0].name, 'git_status');
  assert.equal(relaxedParsed.toolCalls[1].name, 'git_log');
  assert.equal(relaxedParsed.toolCalls[1].arguments.limit, 5);

  // Multiline parameter preserves exact leading code indentation
  const indentedEdit = `<tool_call><function=project_edit_file><parameter=old_text>
    const x = 1;
    return x;
</parameter></function></tool_call>`;
  const indentedParsed = parseAssistantPayload(indentedEdit);
  assert.equal(indentedParsed.toolCalls[0].arguments.old_text, '    const x = 1;\n    return x;');

  // Fenced code blocks mentioning <tool_call> are never executed or stripped
  const proseWithExample = 'Пример формата:\n```xml\n<tool_call><function=git_status></function></tool_call>\n```\nГотово.';
  const exampleParsed = parseAssistantPayload(proseWithExample);
  assert.equal(exampleParsed.toolCalls.length, 0);
  assert.ok(exampleParsed.visibleText.includes('<function=git_status>'));

  // Raw copy builder preserves verbatim rawContent & thinking + generation metadata when provided
  const rawCopy = buildRawAssistantMessageText({
    content: 'Принял',
    rawContent: realWorldMixed,
    thinking: 'Проверю git status',
    model: 'glimmer15',
    providerId: 'local',
    stepNumber: 562,
    createdAt: '23:06',
    usage: {
      inputTokens: 52442,
      outputTokens: 241,
      totalDurationMs: 49800,
      generationMs: 1200,
      tokPerSec: 200.8,
      finishReason: 'stream_eof',
    },
  });
  assert.ok(rawCopy.includes('Модель: glimmer15 (провайдер: local)'));
  assert.ok(rawCopy.includes('finish_reason=stream_eof'));
  assert.ok(rawCopy.includes('prompt=52442, output=241'));
  assert.ok(rawCopy.includes('<think>\nПроверю git status\n</think>'));
  assert.ok(rawCopy.includes('<function=git_status>'));
  assert.ok(rawCopy.includes('</par'));
});

test('parseMarkdownBlocks parses GFM tables and diff code blocks safely', () => {
  const md = `## Сводка

| Поле | Значение |
| --- | --- |
| Стек | Rust + Tauri v2 |

\`\`\`diff src/main.rs
@@ -1,2 +1,2 @@
-old_line()
+new_line()
\`\`\``;

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'table');
  if (blocks[1].type === 'table') {
    assert.deepEqual(blocks[1].headers, ['Поле', 'Значение']);
    assert.deepEqual(blocks[1].rows[0], ['Стек', 'Rust + Tauri v2']);
  }
  assert.equal(blocks[2].type, 'code');
  if (blocks[2].type === 'code') {
    assert.equal(blocks[2].isDiff, true);
    assert.equal(blocks[2].filename, 'src/main.rs');
  }
});

test('URL safety blocks javascript: links in inline tokens', () => {
  assert.equal(isSafeHttpUrl('https://github.com/mwar-ru/mwai'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);

  const tokens = tokenizeInline('Смотри [клик](javascript:alert(1)) и [репо](https://github.com/mwar-ru/mwai)');
  const links = tokens.filter((t) => t.type === 'link');
  assert.equal(links.length, 1);
  if (links[0].type === 'link') {
    assert.equal(links[0].href, 'https://github.com/mwar-ru/mwai');
  }

  const bracketed = tokenizeInline('Watch [[mwai](https://github.com/mwar-ru/mwai)]');
  const bracketLink = bracketed.find((t) => t.type === 'link');
  assert.ok(bracketLink && bracketLink.type === 'link');
  assert.equal(bracketLink.label, 'mwai');
  assert.equal(bracketLink.href, 'https://github.com/mwar-ru/mwai');
});

test('parseAssistantPayload parses ► / ▶ / ▸ bullet tool calls from post-compaction drift without breaking prose bullets', () => {
  const realTrace = `Проверяю фактическое состояние репозитория и файлы перед коммитом.

► project_read_file
{
  "path": "pubspec.yaml"
}

► project_grep
{
  "pattern": "kAppVersion|kReleasesListUri",
  "glob": "lib/*.dart",
  "context_lines": 2,
  "max_results": 40
}

► git_status
{}`;

  const parsed = parseAssistantPayload(realTrace);
  assert.equal(parsed.toolCalls.length, 3);
  assert.equal(parsed.toolCalls[0].name, 'project_read_file');
  assert.deepEqual(parsed.toolCalls[0].arguments, { path: 'pubspec.yaml' });
  assert.equal(parsed.toolCalls[1].name, 'project_grep');
  assert.equal(parsed.toolCalls[1].arguments.context_lines, 2);
  assert.equal(parsed.toolCalls[2].name, 'git_status');
  assert.deepEqual(parsed.toolCalls[2].arguments, {});
  assert.equal(
    parsed.visibleText,
    'Проверяю фактическое состояние репозитория и файлы перед коммитом.',
  );

  // Regular UI/list prose with triangle arrow without snake_case tool + JSON stays intact
  const prose = '▶ Обычный пункт списка без JSON.\n\nКонец.';
  const proseParsed = parseAssistantPayload(prose);
  assert.equal(proseParsed.toolCalls.length, 0);
  assert.equal(proseParsed.visibleText, prose);
});

test('parseAssistantPayload preserves full <think> when model quotes </think> inside backticks or code fences', () => {
  const quotedThink = [
    '<think>',
    'Note: the format shown is `',
    '</think>',
    '',
    '<tool_call>{"name": "tool_name", "args": {...}}` — weird, let me double check.',
    'Still reasoning inside think block.',
    '</think>',
    'Готово, вызываю чтение файла.',
  ].join('\n');

  const parsed = parseAssistantPayload(quotedThink);
  assert.ok(parsed.thinking);
  assert.match(parsed.thinking!, /Note: the format shown is/);
  assert.match(parsed.thinking!, /Still reasoning inside think block\./);
  assert.equal(parsed.toolCalls.length, 0);
  assert.equal(parsed.visibleText, 'Готово, вызываю чтение файла.');

  const fencedThink = [
    '<think>',
    'Example:',
    '```xml',
    '</think>',
    '```',
    'Final reasoning line.',
    '</think>',
    'Ответ.',
  ].join('\n');
  const fencedParsed = parseAssistantPayload(fencedThink);
  assert.match(fencedParsed.thinking || '', /Final reasoning line\./);
  assert.equal(fencedParsed.visibleText, 'Ответ.');
});

test('parseAssistantPayload recovers complete balanced JSON inside unclosed <tool_call> tags while preserving truly truncated calls', () => {
  const qwenUnclosed = [
    '<think>Calling tools now.</think>',
    '<tool_call>{"name": "plan_create", "args": {"title": "Audit", "steps": [{"title": "Read notes"}]}}',
    '<tool_call>',
    '{"name": "project_read_file", "args": {"path": "RELEASE_NOTES.md"}}',
  ].join('\n');

  const parsed = parseAssistantPayload(qwenUnclosed);
  assert.equal(parsed.thinking, 'Calling tools now.');
  assert.equal(parsed.toolCalls.length, 2);
  assert.equal(parsed.toolCalls[0].name, 'plan_create');
  assert.equal(parsed.toolCalls[1].name, 'project_read_file');
  assert.deepEqual(parsed.toolCalls[1].arguments, { path: 'RELEASE_NOTES.md' });
  assert.equal(parsed.visibleText, '');

  // Backticked </tool_call> in fallback message must NOT be stripped
  const fallback = 'Вызов инструмента оборвался до закрытия тега `</tool_call>`.';
  assert.equal(stripToolCallMarkup(fallback), fallback);
});

test('parseAssistantPayload extracts concatenated bare JSON tool calls (glimmer15 step 1045) without breaking normal JSON', () => {
  const glimmerStep1045 =
    '<think>Explore codebase.</think>\n' +
    'Изучаю апдейтер и все места, где показывается общее сообщение — строю план по фактическому коду.' +
    '{"name": "plan_update_step", "args": {"step_id": "step-1", "status": "in_progress", "note": "Читаю git_status, pubspec, CHANGELOG и ищу все вхождения «недоступен»/lastError"}}' +
    '{"name": "git_status", "args": {}}' +
    '{"name": "project_read_file", "args": {"path": "pubspec.yaml"}}' +
    '{"name": "project_read_file", "args": {"path": "CHANGELOG.md", "limit": 80}}' +
    '{"name": "project_grep", "args": {"pattern": "недоступен|lastError|GitHub", "max_results": 80, "context_lines": 2}}' +
    '{"name": "project_read_file", "args": {"path": "lib/updater.dart"}}';

  const parsed = parseAssistantPayload(glimmerStep1045);
  assert.equal(parsed.thinking, 'Explore codebase.');
  assert.equal(
    parsed.visibleText,
    'Изучаю апдейтер и все места, где показывается общее сообщение — строю план по фактическому коду.',
  );
  assert.equal(parsed.toolCalls.length, 6);
  assert.deepEqual(
    parsed.toolCalls.map((c) => c.name),
    [
      'plan_update_step',
      'git_status',
      'project_read_file',
      'project_read_file',
      'project_grep',
      'project_read_file',
    ],
  );
  assert.equal(parsed.toolCalls[0].arguments.step_id, 'step-1');
  assert.deepEqual(parsed.toolCalls[1].arguments, {});
  assert.deepEqual(parsed.toolCalls[2].arguments, { path: 'pubspec.yaml' });
  assert.deepEqual(parsed.toolCalls[3].arguments, { path: 'CHANGELOG.md', limit: 80 });
  assert.equal(parsed.toolCalls[4].arguments.pattern, 'недоступен|lastError|GitHub');
  assert.deepEqual(parsed.toolCalls[5].arguments, { path: 'lib/updater.dart' });
  assert.equal(parsed.toolCalls[0].rawFormat, 'json');
});

test('parseAssistantPayload handles stringified arguments, no-args bare calls, [tool_call] BBCode, and unmatched backticks across }{', () => {
  const mixed =
    'Проверяю:\n' +
    '[tool_call]{"name": "git_log", "arguments": "{\\"limit\\": 5}"}[/tool_call]\n' +
    '{"name": "git_status"}\n' +
    '{"name": "project_read_file", "arguments": "{\\"path\\": \\"lib/updater.dart\\"}"}\n' +
    '{"name": "project_grep", "args": {"pattern": "`broken1"}}{"name": "project_read_file", "args": {"path": "foo`bar"}}';

  const parsed = parseAssistantPayload(mixed);
  assert.equal(parsed.visibleText, 'Проверяю:');
  assert.equal(parsed.toolCalls.length, 5);
  assert.equal(parsed.toolCalls[0].name, 'git_log');
  assert.deepEqual(parsed.toolCalls[0].arguments, { limit: 5 });
  assert.equal(parsed.toolCalls[1].name, 'git_status');
  assert.deepEqual(parsed.toolCalls[1].arguments, {});
  assert.equal(parsed.toolCalls[2].name, 'project_read_file');
  assert.deepEqual(parsed.toolCalls[2].arguments, { path: 'lib/updater.dart' });
  assert.equal(parsed.toolCalls[3].name, 'project_grep');
  assert.deepEqual(parsed.toolCalls[3].arguments, { pattern: '`broken1' });
  assert.equal(parsed.toolCalls[4].name, 'project_read_file');
  assert.deepEqual(parsed.toolCalls[4].arguments, { path: 'foo`bar' });
});

test('stripToolCallMarkup strips streaming bare JSON tail while preserving normal JSON prose and fenced blocks', () => {
  assert.equal(
    stripToolCallMarkup('Изучаю...\n{"name": "project_read_file", "args": {"path": "lib/upd'),
    'Изучаю...',
  );
  assert.equal(stripToolCallMarkup('Изучаю...\n{"name": "project_read'), 'Изучаю...');

  const normalJson =
    'Пример объекта: {"name": "mwai", "version": "0.5.7"} и {"name": "alice", "role": "admin"}.\n' +
    '```json\n{"name": "project_read_file", "args": {"path": "README.md"}}\n```';
  const parsedNormal = parseAssistantPayload(normalJson);
  assert.equal(parsedNormal.toolCalls.length, 0);
  assert.equal(stripToolCallMarkup(normalJson), normalJson);
});

test('parseAssistantPayload extracts and unwraps namespaced <atem:function_calls> (glimmer15 step 1051)', () => {
  const step1051 = [
    '<think>Need read full _checkForUpdate.</think>',
    'Нашёл подозрительный участок в `main.dart` (строки 583–596). Читаю `_checkForUpdate` полностью и проверяю, как `_checker` создаётся и не перезаписывается ли `lastError`.<atem:function_calls>',
    '<atem:invoke name="tool_call">',
    '<atem:parameter name="name">project_read_file</atem:parameter>',
    '<atem:parameter name="args">{"path": "lib/main.dart", "offset": 550, "limit": 90}</atem:parameter>',
    '</atem:invoke>',
    '</atem:function_calls>',
  ].join('\n');

  const parsed = parseAssistantPayload(step1051);
  assert.equal(parsed.thinking, 'Need read full _checkForUpdate.');
  assert.equal(parsed.toolCalls.length, 1);
  assert.equal(parsed.toolCalls[0].name, 'project_read_file');
  assert.deepEqual(parsed.toolCalls[0].arguments, {
    path: 'lib/main.dart',
    offset: 550,
    limit: 90,
  });
  assert.equal(
    parsed.visibleText,
    'Нашёл подозрительный участок в `main.dart` (строки 583–596). Читаю `_checkForUpdate` полностью и проверяю, как `_checker` создаётся и не перезаписывается ли `lastError`.',
  );

  // Direct namespaced invoke without double wrapper + multi-call batch
  const direct = [
    'Смотрю:',
    '<atem:function_calls>',
    '<atem:invoke name="git_status"></atem:invoke>',
    '<atem:invoke name="project_read_file"><atem:parameter name="path">pubspec.yaml</atem:parameter></atem:invoke>',
    '</atem:function_calls>',
  ].join('\n');
  const directParsed = parseAssistantPayload(direct);
  assert.equal(directParsed.toolCalls.length, 2);
  assert.equal(directParsed.toolCalls[0].name, 'git_status');
  assert.deepEqual(directParsed.toolCalls[0].arguments, {});
  assert.equal(directParsed.toolCalls[1].name, 'project_read_file');
  assert.deepEqual(directParsed.toolCalls[1].arguments, { path: 'pubspec.yaml' });

  // Truncated streaming tail is stripped cleanly while inline code mentions remain intact
  assert.equal(
    stripToolCallMarkup('Проверяю `<atem:function_calls>`:\n<atem:function_calls>\n<atem:invoke name="tool_call">'),
    'Проверяю `<atem:function_calls>`:',
  );
});

test('stripToolCallMarkup cleans orphaned <atem:parameter>...</atem:invoke></atem:function_calls> (glimmer15 step 1075) without guessing tools', () => {
  const step1075 =
    'Да, по геймпаду правки нужны. Добираю последние детали и закрываю план диагностики.' +
    '<atem:parameter name="step_id">step-1</atem:parameter>\n' +
    '<atem:parameter name="status">done</atem:parameter>\n' +
    '<atem:parameter name="note">Лог: prime #1 нашёл 1</atem:parameter>\n' +
    '</atem:invoke>\n' +
    '</atem:function_calls><atem:parameter name="step_id">step-2</atem:parameter>\n' +
    '<atem:parameter name="text">План фикса</atem:parameter>\n' +
    '</atem:invoke>\n' +
    '</atem:function_calls>';

  const parsed = parseAssistantPayload(step1075);
  assert.equal(parsed.toolCalls.length, 0);
  assert.equal(
    parsed.visibleText,
    'Да, по геймпаду правки нужны. Добираю последние детали и закрываю план диагностики.',
  );

  // Unclosed trailing orphaned parameter during streaming is stripped too
  assert.equal(
    stripToolCallMarkup('Закрываю план.<atem:parameter name="note">незакрытый хвост'),
    'Закрываю план.',
  );

  // Code examples mentioning <atem:parameter> stay untouched
  const codeExample = 'Пример: `<atem:parameter name="id">1</atem:parameter>`\n```xml\n<parameter name="x">y</parameter>\n```';
  assert.equal(stripToolCallMarkup(codeExample), codeExample);
});

test('parseAssistantPayload recovers bare payload-only plan_create JSON (glimmer15-basalt step 8) and strips raw JSON from visibleText', async () => {
  const { applyPlanAgentToolCall } = await import('./agentPlan');

  const realTrace =
    '<think>\nNeed plan_create now. Use steps array. Ensure JSON valid.\n</think>\n\n' +
    'Итог исследования: недокументированный скрипт — `PSScripts/1_Scripts/Get-ChatterChannels.ps1` (1337 строк). ' +
    'Его нет в `SCRIPT_CATALOG`, `PROGRESS` (там 18 скриптов), `MIGRATION_PLAN` и отчётах `Analysis/Scripts/` (только 18). ' +
    'Сохраняю итоговый план работы.' +
    JSON.stringify({
      title: 'Документирование Get-ChatterChannels.ps1 и синхронизация анализа',
      goal: 'Документировать новый недокументированный PowerShell-скрипт Get-ChatterChannels.ps1 и синхронизировать сводные документы проекта.',
      steps: [
        {
          title: 'Создать индивидуальный отчёт Analysis/Scripts/Get-ChatterChannels.md',
          substeps: ['По шаблону Decode.md', 'Описать API и режимы'],
        },
        {
          title: 'Синхронизировать сводные документы',
          substeps: ['SCRIPT_CATALOG.md', 'PROGRESS.md', 'MIGRATION_PLAN.md'],
        },
        {
          title: 'Проверить полноту документации',
          substeps: ['project_grep по Get-ChatterChannels'],
        },
        {
          title: 'Принять решение о переносе на Python (без кода до решения)',
          substeps: ['Оценить пробелы SDK'],
        },
        {
          title: 'Реализация Python-порта (только после шага 4)',
          substeps: ['Создать get_chatter_channels.py', 'Покрыть тестами'],
        },
      ],
    });

  const parsed = parseAssistantPayload(realTrace);
  assert.equal(parsed.thinking, 'Need plan_create now. Use steps array. Ensure JSON valid.');
  assert.equal(parsed.toolCalls.length, 1);
  assert.equal(parsed.toolCalls[0].name, 'plan_create');
  assert.equal(parsed.toolCalls[0].rawFormat, 'json');
  assert.equal(
    parsed.toolCalls[0].arguments.title,
    'Документирование Get-ChatterChannels.ps1 и синхронизация анализа',
  );
  assert.equal(
    parsed.visibleText,
    'Итог исследования: недокументированный скрипт — `PSScripts/1_Scripts/Get-ChatterChannels.ps1` (1337 строк). ' +
      'Его нет в `SCRIPT_CATALOG`, `PROGRESS` (там 18 скриптов), `MIGRATION_PLAN` и отчётах `Analysis/Scripts/` (только 18). ' +
      'Сохраняю итоговый план работы.',
  );

  // Applying the recovered tool call must create a complete 5-step plan in PLAN mode
  const outcome = applyPlanAgentToolCall(
    null,
    parsed.toolCalls[0].name,
    parsed.toolCalls[0].arguments,
    8,
    'plan',
    'user-msg-1',
  );
  assert.equal(outcome.status, 'ok');
  assert.ok(outcome.nextPlan);
  assert.equal(outcome.nextPlan!.steps.length, 5);
  assert.equal(outcome.nextPlan!.steps[0].substeps?.length, 2);

  // Also works when wrapped in <tool_call> without "name", or for plan_ask_questions / plan_update_step
  const wrappedNameless =
    'Готово.<tool_call>{"title":"Уточнения","questions":[{"question":"Какая категория?","options":[{"label":"Network"}]}]}</tool_call>' +
    '{"step_id":"step-1","status":"done","note":"Готово"}';
  const wrappedParsed = parseAssistantPayload(wrappedNameless);
  assert.equal(wrappedParsed.visibleText, 'Готово.');
  assert.deepEqual(
    wrappedParsed.toolCalls.map((c) => c.name),
    ['plan_ask_questions', 'plan_update_step'],
  );

  // Streaming truncated bare plan_create tail is hidden cleanly
  assert.equal(
    stripToolCallMarkup('Сохраняю план.{"title": "Аудит", "goal": "Проверить", "steps": [{"title": "Шаг 1'),
    'Сохраняю план.',
  );

  // Non-plan JSON in prose and fenced JSON blocks must NOT be extracted or stripped
  const safeProse =
    'Обычный объект: {"title": "Книга", "author": "Иван"} и пример в блоке:\n' +
    '```json\n{"title": "План", "goal": "Тест", "steps": [{"title": "Шаг 1"}]}\n```';
  const safeParsed = parseAssistantPayload(safeProse);
  assert.equal(safeParsed.toolCalls.length, 0);
  assert.equal(stripToolCallMarkup(safeProse), safeProse);
});

test('parseAssistantPayload recovers bare JSON and bullet mcp::server::tool calls (glimmer15-basalt chat trace)', () => {
  const realTrace =
    '<think>\nCall whoami first.\n</think>\n\n' +
    'Проверю права доступа и найду самую свежую сделку по дате создания.' +
    '{"name": "mcp::mcp-1798474837895::whoami", "args": {}}';

  const parsed = parseAssistantPayload(realTrace);
  assert.equal(parsed.thinking, 'Call whoami first.');
  assert.equal(
    parsed.visibleText,
    'Проверю права доступа и найду самую свежую сделку по дате создания.',
  );
  assert.equal(parsed.toolCalls.length, 1);
  assert.equal(parsed.toolCalls[0].name, 'mcp::mcp-1798474837895::whoami');
  assert.deepEqual(parsed.toolCalls[0].arguments, {});
  assert.equal(parsed.toolCalls[0].rawFormat, 'json');

  // Bullet fallback and no-args known MCP tool name also work
  const bulletTrace = 'Проверяю.\n► mcp::srv-1::analytics_query {"sql": "SELECT 1"}';
  const bulletParsed = parseAssistantPayload(bulletTrace);
  assert.equal(bulletParsed.toolCalls.length, 1);
  assert.equal(bulletParsed.toolCalls[0].name, 'mcp::srv-1::analytics_query');
  assert.deepEqual(bulletParsed.toolCalls[0].arguments, { sql: 'SELECT 1' });

  const noArgsTrace = 'Проверю.{"name": "mcp::srv-1::whoami"}';
  const noArgsParsed = parseAssistantPayload(noArgsTrace);
  assert.equal(noArgsParsed.toolCalls.length, 1);
  assert.equal(noArgsParsed.toolCalls[0].name, 'mcp::srv-1::whoami');
  assert.deepEqual(noArgsParsed.toolCalls[0].arguments, {});

  // Truncated streaming bare mcp:: call tail is stripped cleanly
  assert.equal(
    stripToolCallMarkup('Проверяю.{"name": "mcp::mcp-1798474837895::who'),
    'Проверяю.',
  );

  // Arbitrary colon strings that are not mcp::server::tool must NOT be treated as tool calls
  const nonTool = 'Пример: {"name": "foo: bar", "args": {}}';
  assert.equal(parseAssistantPayload(nonTool).toolCalls.length, 0);
  assert.equal(stripToolCallMarkup(nonTool), nonTool);
});
