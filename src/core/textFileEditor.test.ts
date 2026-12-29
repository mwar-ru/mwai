import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  computeUnifiedLineDiff,
  createZipArchive,
  editTextFileContent,
  executeTextFileEditTool,
  executeTextFileGenerateTool,
  executeZipPackageTool,
  findChatEditableTextAttachment,
  isAttachmentEligibleForOriginalEdit,
  isEditableTextFileName,
} from './textFileEditor';

test('isEditableTextFileName and original-edit eligibility recognize text, code, and office files', () => {
  assert.equal(isEditableTextFileName('notes.md'), true);
  assert.equal(isEditableTextFileName('config.json'), true);
  assert.equal(isEditableTextFileName('Dockerfile'), true);
  assert.equal(isEditableTextFileName('photo.png', 'image/png'), false);

  assert.equal(
    isAttachmentEligibleForOriginalEdit({ name: 'report.docx', kind: 'document' }),
    true,
  );
  assert.equal(
    isAttachmentEligibleForOriginalEdit({ name: 'script.py', kind: 'code' }),
    true,
  );
  assert.equal(
    isAttachmentEligibleForOriginalEdit({ name: 'screenshot.png', kind: 'image' }),
    false,
  );
});

test('editTextFileContent applies replace (occurrence & word_boundary), replace_lines, insert, delete, and preserves CRLF', () => {
  const source = [
    'const mode = "dev";',
    'const text = "текст с переносом и текст";',
    'const count = 1;',
    'const obsolete = true;',
  ].join('\r\n');

  const res = editTextFileContent(
    source,
    [
      { op: 'replace', find: 'текст', replace: 'ТЕКСТ', occurrence: 1, word_boundary: true },
      { op: 'replace_lines', start_line: 3, end_line: 3, content: 'const count = 42;' },
      { op: 'delete_lines', start_line: 4, end_line: 4 },
      { op: 'insert_after', line: 1, content: 'const env = "prod";' },
      { op: 'append', content: 'export { mode, count };' },
    ],
    'app.ts',
  );

  assert.equal(res.warnings.length, 0);
  assert.equal(res.appliedCount, 5);
  assert.ok(res.content.includes('\r\n'), 'Should preserve CRLF line endings');
  assert.equal(
    res.content.replace(/\r\n/g, '\n'),
    [
      'const mode = "dev";',
      'const env = "prod";',
      'const text = "ТЕКСТ с переносом и текст";',
      'const count = 42;',
      'export { mode, count };',
    ].join('\n'),
  );
  assert.ok(res.addedLines >= 3);
  assert.ok(res.removedLines >= 2);
  assert.match(res.diffText, /--- a\/app\.ts/);
  assert.match(res.diffText, /\+const env = "prod";/);
  assert.match(res.diffText, /-const obsolete = true;/);
});

test('computeUnifiedLineDiff returns empty string when unchanged and valid hunks when changed', () => {
  const unchanged = computeUnifiedLineDiff('a\nb\n', 'a\nb\n', 'same.txt');
  assert.equal(unchanged.diffText, '');
  assert.equal(unchanged.addedLines, 0);
  assert.equal(unchanged.removedLines, 0);

  const changed = computeUnifiedLineDiff('line1\nline2\nline3', 'line1\nLINE_TWO\nline3\nline4', 'doc.txt');
  assert.equal(changed.addedLines, 2);
  assert.equal(changed.removedLines, 1);
  assert.match(changed.diffText, /-line2/);
  assert.match(changed.diffText, /\+LINE_TWO/);
  assert.match(changed.diffText, /\+line4/);
});

test('executeTextFileGenerateTool and executeTextFileEditTool return attachment cards with diffText', async () => {
  const gen = await executeTextFileGenerateTool({
    toolName: 'generate_text_file',
    args: { file_name: 'todo.md', content: '# Todo\n- Task 1\n- Task 2' },
  });
  assert.equal(gen.result.status, 'ok');
  assert.ok(gen.attachment);
  assert.equal(gen.attachment.name, 'todo.md');

  const edited = await executeTextFileEditTool({
    toolName: 'edit_file',
    args: {
      file_name: 'todo.md',
      operations: [{ op: 'replace', find: 'Task 2', replace: 'Task 2 (done)' }],
    },
    readSourceText: async () => ({
      text: gen.attachment!.textContent!,
      fileName: gen.attachment!.name,
      mimeType: gen.attachment!.mimeType,
    }),
  });
  assert.equal(edited.result.status, 'ok');
  assert.ok(edited.attachment);
  assert.match(edited.attachment.textContent ?? '', /Task 2 \(done\)/);
  assert.match(edited.attachment.diffText ?? '', /\+- Task 2 \(done\)/);
});

test('findChatEditableTextAttachment skips office binaries and matches by name or sourceDiskPath', () => {
  const found = findChatEditableTextAttachment(
    [
      {
        attachments: [
          {
            id: 'a1',
            name: 'config.json',
            sizeBytes: 120,
            kind: 'code',
            sourceDiskPath: 'C:\\Work\\config.json',
          },
          {
            id: 'a2',
            name: 'report.docx',
            sizeBytes: 4000,
            kind: 'document',
          },
        ],
      },
    ],
    {},
  );
  assert.equal(found?.id, 'a1');
});

test('createZipArchive and executeZipPackageTool bundle multiple files with deduplicated names', async () => {
  const enc = new TextEncoder();
  const zipRes = await createZipArchive([
    { name: 'report.txt', bytes: enc.encode('hello') },
    { name: 'report.txt', bytes: enc.encode('second') },
  ]);
  assert.equal(zipRes.fileCount, 2);
  const loaded = await JSZip.loadAsync(zipRes.bytes);
  assert.equal(await loaded.file('report.txt')?.async('string'), 'hello');
  assert.equal(await loaded.file('report_2.txt')?.async('string'), 'second');

  const toolRes = await executeZipPackageTool({
    toolName: 'create_zip',
    args: { archive_name: 'export', files: ['a.txt'] },
    resolveFiles: async () => [{ name: 'a.txt', bytes: enc.encode('alpha') }],
  });
  assert.equal(toolRes.result.status, 'ok');
  assert.equal(toolRes.attachment?.name, 'export.zip');
});
