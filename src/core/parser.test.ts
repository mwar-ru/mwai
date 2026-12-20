import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSafeHttpUrl,
  parseAssistantPayload,
  parseMarkdownBlocks,
  recoverJsonObject,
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
});
