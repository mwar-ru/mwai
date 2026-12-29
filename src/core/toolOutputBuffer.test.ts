import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ToolOutputBuffer,
  executeToolOutputQuery,
  formatBufferedToolOutputPreview,
  splitMwaiExtractArg,
} from './toolOutputBuffer';

test('ToolOutputBuffer stores large JSON output without truncation and generates schema preview', () => {
  const buf = new ToolOutputBuffer();
  const tasks = Array.from({ length: 120 }, (_, i) => ({
    id: i + 1,
    title: `Задача #${i + 1}`,
    status: i % 3 === 0 ? 'done' : i % 3 === 1 ? 'in_progress' : 'todo',
    priority: (i % 5) + 1,
    assignee: { name: i % 2 === 0 ? 'Алексей' : 'Мария', role: 'dev' },
    description_html: '<p>' + 'Длинный текст описания '.repeat(12) + '</p>',
  }));
  const raw = JSON.stringify({ meta: { total: 120 }, data: { tasks } }, null, 2);
  assert.ok(raw.length > 20_000);

  const entry = buf.store({
    toolName: 'mcp::tracker::list_tasks',
    summary: 'MCP list_tasks',
    rawOutput: raw,
  });
  assert.equal(entry.id, 'out_1');
  assert.equal(entry.format, 'json');
  assert.equal(entry.rawOutput.length, raw.length);

  const preview = formatBufferedToolOutputPreview(entry, 6500);
  assert.match(preview, /output_id="out_1"/);
  assert.match(preview, /data\.tasks/);
  assert.match(preview, /120 элементов/);
  assert.match(preview, /assignee\.name/);
  assert.ok(preview.length < 6500);
});

test('tool_output_query extract parses 100% of buffered JSON records with where/fields/sort/group', () => {
  const buf = new ToolOutputBuffer();
  const tasks = Array.from({ length: 80 }, (_, i) => ({
    id: i + 1,
    title: i === 79 ? 'Критичный релиз v0.8.14' : `Обычная задача ${i + 1}`,
    status: i % 4 === 0 ? 'done' : 'open',
    score: (i + 1) * 10,
    assignee: { name: i % 2 === 0 ? 'Ivan' : 'Elena' },
    bloat: 'X'.repeat(500),
  }));
  const entry = buf.store({
    toolName: 'mcp::tracker::list_tasks',
    summary: '80 tasks',
    rawOutput: JSON.stringify({ items: tasks }),
  });

  // Extract the VERY LAST item (which would have been lost to naive 6500-char slicing!)
  const extracted = executeToolOutputQuery(buf, {
    output_id: entry.id,
    mode: 'extract',
    root_path: 'items',
    where: [
      { field: 'status', op: 'eq', value: 'open' },
      { field: 'title', op: 'contains', value: '0.8.14' },
    ],
    fields: ['id', 'title', 'assignee.name', 'score'],
    format: 'table',
  });
  assert.equal(extracted.status, 'ok');
  assert.match(extracted.output, /80 \| Критичный релиз v0\.8\.14 \| Elena \| 800/);
  assert.doesNotMatch(extracted.output, /XXXX/);

  // Group aggregation across all 80 records
  const grouped = executeToolOutputQuery(buf, {
    output_id: entry.id,
    mode: 'extract',
    root_path: 'items',
    group_by: 'status',
    sum_field: 'score',
  });
  assert.equal(grouped.status, 'ok');
  assert.match(grouped.output, /open: 60 шт\./);
  assert.match(grouped.output, /done: 20 шт\./);
});

test('tool_output_query supports lossless line/offset slice, grep, regex_extract, and markdown sections', () => {
  const buf = new ToolOutputBuffer();
  const md = [
    '# Введение',
    'Краткое описание проекта.',
    ...Array.from({ length: 60 }, (_, i) => `Строка лога #${i + 1}: ok`),
    '# Ошибки сборки',
    'ERROR_CODE=E4042: отсутствует модуль foo_bar',
    'ERROR_CODE=E5001: таймаут подключения',
    '# Итог',
    'Сборка завершена с 2 ошибками.',
  ].join('\n');

  const entry = buf.store({
    toolName: 'project_run_command',
    summary: 'build log',
    rawOutput: md,
  });
  assert.equal(entry.format, 'markdown');

  const grepRes = executeToolOutputQuery(buf, {
    output_id: entry.id,
    mode: 'grep',
    pattern: 'ERROR_CODE=',
    context_lines: 1,
  });
  assert.equal(grepRes.status, 'ok');
  assert.match(grepRes.output, /E4042/);
  assert.match(grepRes.output, /E5001/);

  const regexRes = executeToolOutputQuery(buf, {
    output_id: entry.id,
    mode: 'regex_extract',
    pattern: 'ERROR_CODE=(E\\d+)',
    group: 1,
  });
  assert.equal(regexRes.status, 'ok');
  assert.match(regexRes.output, /1\. E4042/);
  assert.match(regexRes.output, /2\. E5001/);

  const secRes = executeToolOutputQuery(buf, {
    output_id: entry.id,
    mode: 'sections',
    match: 'Ошибки сборки',
  });
  assert.equal(secRes.status, 'ok');
  assert.match(secRes.output, /отсутствует модуль foo_bar/);

  // Lossless chunk pagination via slice
  const s1 = executeToolOutputQuery(buf, {
    output_id: entry.id,
    mode: 'slice',
    start_line: 63,
    end_line: 70,
  });
  assert.equal(s1.status, 'ok');
  assert.match(s1.output, /# Ошибки сборки/);
  assert.match(s1.output, /Сборка завершена с 2 ошибками/);
});

test('splitMwaiExtractArg cleanly removes _mwai_extract before external MCP invocation', () => {
  const { cleanArgs, extractSpec } = splitMwaiExtractArg({
    project: 'mwai',
    limit: 200,
    _mwai_extract: {
      mode: 'extract',
      root_path: 'issues',
      fields: ['id', 'title'],
      format: 'table',
    },
  });
  assert.deepEqual(cleanArgs, { project: 'mwai', limit: 200 });
  assert.equal(extractSpec?.root_path, 'issues');
  assert.deepEqual(extractSpec?.fields, ['id', 'title']);
});
