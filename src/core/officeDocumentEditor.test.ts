import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  extractDocumentContent,
  generateOfficeDocument,
} from './officeDocuments';
import {
  editOfficeDocument,
  parseSpreadsheetCellRef,
} from './officeDocumentEditor';

test('parseSpreadsheetCellRef parses A1 and $AA$12 coordinates', () => {
  assert.deepEqual(parseSpreadsheetCellRef('A1'), { col: 1, row: 1 });
  assert.deepEqual(parseSpreadsheetCellRef('c5'), { col: 3, row: 5 });
  assert.deepEqual(parseSpreadsheetCellRef('$AA$12'), { col: 27, row: 12 });
  assert.equal(parseSpreadsheetCellRef('bad'), null);
});

test('DOCX in-place edit handles split XML runs, table updates, append_table_row, insert_after, and preserves styles', async () => {
  const gen = await generateOfficeDocument({
    format: 'docx',
    fileName: 'report.docx',
    title: 'Отчёт по задаче 414711',
    sections: [
      {
        heading: 'Участники',
        paragraphs: ['Ответственный: Никифоров Михаил', 'Соисполнитель: ID_183_PLACEHOLDER'],
        table: {
          headers: ['Сотрудник', 'Часы'],
          rows: [['Никифоров Михаил', '8 ч 57 мин']],
        },
      },
    ],
  });

  // Deliberately split ID_183_PLACEHOLDER across 3 <w:r><w:t> runs with bold styling to simulate Word
  const zip = await JSZip.loadAsync(gen.bytes);
  const rawDoc = await zip.file('word/document.xml')!.async('string');
  const splitDoc = rawDoc.replace(
    'ID_183_PLACEHOLDER',
    'ID_</w:t></w:r><w:r><w:rPr><w:b/><w:color w:val="DC2626"/></w:rPr><w:t>183_</w:t></w:r><w:r><w:t>PLACEHOLDER',
  );
  zip.file('word/document.xml', splitDoc);
  const splitBytes = await zip.generateAsync({ type: 'uint8array' });

  const edited = await editOfficeDocument({
    bytes: splitBytes,
    fileName: 'report.docx',
    operations: [
      { op: 'replace_text', find: 'ID_183_PLACEHOLDER', replace: 'Иванов Алексей (183)' },
      { op: 'insert_after', anchor: 'Никифоров Михаил', text: 'Проверено: 28.12.2026' },
      { op: 'set_table_cell', table_index: 1, row: 2, col: 2, value: '9 ч 15 мин' },
      { op: 'append_table_row', table_index: 1, values: ['Иванов Алексей', '2 ч 30 мин'] },
      { op: 'append_heading', level: 2, text: 'Итог' },
      { op: 'append_bullets', bullets: ['Все правки внесены in-place'] },
    ],
  });

  assert.equal(edited.format, 'docx');
  assert.ok(edited.appliedCount >= 5);
  assert.equal(edited.warnings.length, 0);

  const extracted = await extractDocumentContent(edited.bytes, 'report.docx');
  assert.match(extracted.text, /Иванов Алексей \(183\)/);
  assert.doesNotMatch(extracted.text, /ID_183_PLACEHOLDER/);
  assert.match(extracted.text, /Проверено: 28\.12\.2026/);
  assert.match(extracted.text, /9 ч 15 мин/);
  assert.match(extracted.text, /2 ч 30 мин/);
  assert.match(extracted.text, /Все правки внесены in-place/);

  // Verify original run formatting wasn't stripped
  const editedZip = await JSZip.loadAsync(edited.bytes);
  const editedXml = await editedZip.file('word/document.xml')!.async('string');
  assert.match(editedXml, /w:color w:val="DC2626"/);
});

test('XLSX in-place edit updates cells, writes formulas, appends rows, renames and adds sheets without losing existing sheets', async () => {
  const gen = await generateOfficeDocument({
    format: 'xlsx',
    fileName: 'budget.xlsx',
    sheets: [
      {
        name: 'Бюджет',
        headers: ['Статья', 'Сумма'],
        rows: [
          ['Серверы', 12000],
          ['Домены', 3000],
        ],
      },
    ],
  });

  const edited = await editOfficeDocument({
    bytes: gen.bytes,
    fileName: 'budget.xlsx',
    operations: [
      { op: 'set_cell', sheet: 'Бюджет', cell: 'B2', value: 15500 },
      { op: 'append_row', sheet: 'Бюджет', values: ['Итого', '=SUM(B2:B3)'] },
      { op: 'replace_text', sheet: 'Бюджет', find: 'Домены', replace: 'Домены и SSL' },
      { op: 'add_sheet', new_name: 'Сводка', headers: ['Метрика', 'Значение'], rows: [['Статус', 'OK']] },
    ],
  });

  assert.equal(edited.format, 'xlsx');
  assert.equal(edited.warnings.length, 0);

  const editedZip = await JSZip.loadAsync(edited.bytes);
  const sheet1Xml = await editedZip.file('xl/worksheets/sheet1.xml')!.async('string');
  assert.match(sheet1Xml, /<f>SUM\(B2:B3\)<\/f>/);

  const extracted = await extractDocumentContent(edited.bytes, 'budget.xlsx');
  assert.match(extracted.text, /15500/);
  assert.match(extracted.text, /Домены и SSL/);
  assert.match(extracted.text, /Сводка/);
  assert.match(extracted.text, /Статус/);
});

test('PPTX in-place edit replaces text, updates bullets, and duplicates slide preserving theme', async () => {
  const gen = await generateOfficeDocument({
    format: 'pptx',
    fileName: 'deck.pptx',
    slides: [
      { title: 'План Q1', bullets: ['Запуск релиза', 'Сбор обратной связи'] },
      { title: 'Метрики', bullets: ['NPS: TBD'] },
    ],
  });

  const edited = await editOfficeDocument({
    bytes: gen.bytes,
    fileName: 'deck.pptx',
    operations: [
      { op: 'replace_text', find: 'TBD', replace: '78' },
      { op: 'append_slide_bullets', slide: 1, bullets: ['Автоматизация CI'] },
      {
        op: 'duplicate_slide',
        slide: 2,
        title: 'План Q2',
        bullets: ['Масштабирование'],
      },
    ],
  });

  assert.equal(edited.format, 'pptx');
  assert.equal(edited.warnings.length, 0);

  const extracted = await extractDocumentContent(edited.bytes, 'deck.pptx');
  assert.equal(extracted.metadata.slideCount, 3);
  assert.match(extracted.text, /NPS: 78/);
  assert.match(extracted.text, /Автоматизация CI/);
  assert.match(extracted.text, /План Q2/);
  assert.match(extracted.text, /Масштабирование/);
});

test('CSV in-place edit preserves semicolon delimiter and UTF-8 BOM', async () => {
  const bomCsv = new Uint8Array([
    0xef, 0xbb, 0xbf,
    ...new TextEncoder().encode('Имя;Роль\r\nМихаил;Lead\r\n'),
  ]);
  const edited = await editOfficeDocument({
    bytes: bomCsv,
    fileName: 'team.csv',
    operations: [
      { op: 'set_cell', cell: 'B2', value: 'Architect' },
      { op: 'append_row', values: ['Алексей', 'Developer'] },
      { op: 'add_column', column_name: 'Статус', default_value: 'active' },
    ],
  });

  assert.equal(edited.bytes[0], 0xef);
  const text = new TextDecoder('utf-8').decode(edited.bytes.subarray(3));
  assert.match(text, /Имя;Роль;Статус/);
  assert.match(text, /Михаил;Architect;active/);
  assert.match(text, /Алексей;Developer;active/);
});

test('DOCX generation renders <span style="color:red"> as native Word color XML without leaking raw HTML tags', async () => {
  const gen = await generateOfficeDocument({
    format: 'docx',
    fileName: 'colored.docx',
    title: 'Проверка форматирования',
    markdown: [
      '<span style="color:red">IF и перенос строк:</span> обычный текст и <mark>подсветка</mark>',
      '',
      '- <span style="color:#16a34a; font-weight:bold">Зелёный жирный пункт</span>',
    ].join('\n'),
  });

  const zip = await JSZip.loadAsync(gen.bytes);
  const xml = await zip.file('word/document.xml')!.async('string');
  assert.match(xml, /<w:color w:val="DC2626"\/>/);
  assert.match(xml, /<w:color w:val="16A34A"\/>/);
  assert.match(xml, /<w:shd[^>]*w:fill="FEF08A"/);
  assert.doesNotMatch(xml, /&lt;span/i);
  assert.doesNotMatch(xml, /&lt;mark/i);

  const extracted = await extractDocumentContent(gen.bytes, 'colored.docx');
  assert.match(extracted.text, /IF и перенос строк:/);
  assert.doesNotMatch(extracted.text, /<span/i);
});

test('DOCX in-place style_text and style_table_cell apply native Word color/bold/background without rewriting document', async () => {
  const gen = await generateOfficeDocument({
    format: 'docx',
    fileName: 'styled.docx',
    sections: [
      {
        heading: 'Инструкция',
        paragraphs: ['IF и перенос строк: проверьте отступы'],
        table: {
          headers: ['Статус', 'Комментарий'],
          rows: [['Ошибка', 'Нужно исправить']],
        },
      },
    ],
  });

  const edited = await editOfficeDocument({
    bytes: gen.bytes,
    fileName: 'styled.docx',
    operations: [
      {
        op: 'style_text',
        find: 'IF и перенос строк:',
        color: 'red',
        bold: true,
        highlight: 'yellow',
      },
      {
        op: 'style_table_cell',
        table_index: 1,
        row: 2,
        col: 1,
        color: '#b91c1c',
        background: '#fee2e2',
        bold: true,
      },
    ],
  });

  assert.equal(edited.warnings.length, 0);
  const zip = await JSZip.loadAsync(edited.bytes);
  const xml = await zip.file('word/document.xml')!.async('string');
  assert.match(xml, /<w:color w:val="DC2626"\/>/);
  assert.match(xml, /<w:color w:val="B91C1C"\/>/);
  assert.match(xml, /w:fill="FEE2E2"/);
  assert.doesNotMatch(xml, /<span/i);
});

test('XLSX in-place set_cell applies font color, bold, and fill background via xl/styles.xml', async () => {
  const gen = await generateOfficeDocument({
    format: 'xlsx',
    fileName: 'styled.xlsx',
    sheets: [{ name: 'Лист1', headers: ['Пункт', 'Статус'], rows: [['IF и перенос строк', 'FAIL']] }],
  });

  const edited = await editOfficeDocument({
    bytes: gen.bytes,
    fileName: 'styled.xlsx',
    operations: [
      {
        op: 'set_cell',
        sheet: 'Лист1',
        cell: 'B2',
        value: 'КРИТИЧНО',
        color: 'red',
        background: '#fef08a',
        bold: true,
      },
    ],
  });

  assert.equal(edited.warnings.length, 0);
  const zip = await JSZip.loadAsync(edited.bytes);
  const stylesXml = await zip.file('xl/styles.xml')!.async('string');
  const sheetXml = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
  assert.match(stylesXml, /rgb="FFDC2626"/);
  assert.match(stylesXml, /rgb="FFFEF08A"/);
  assert.match(sheetXml, /<c r="B2"[^>]*s="\d+"/);
});

test('executeOfficeEditDocumentTool and findChatEditableAttachment locate latest DOCX and edit in-place', async () => {
  const { executeOfficeEditDocumentTool, findChatEditableAttachment, isOfficeEditToolName } =
    await import('./officeToolRunner');
  assert.equal(isOfficeEditToolName('project_edit_document'), true);
  assert.equal(isOfficeEditToolName('edit_document'), true);
  assert.equal(isOfficeEditToolName('generate_document'), false);

  const gen = await generateOfficeDocument({
    format: 'docx',
    fileName: 'task_414711.docx',
    markdown: 'IF и перенос строк: исходная строка',
  });

  const found = findChatEditableAttachment([
    {
      attachments: [
        {
          id: 'att-1',
          name: 'screenshot.png',
          sizeBytes: 100,
          kind: 'image',
          mimeType: 'image/png',
        },
        {
          id: 'att-2',
          name: 'task_414711.docx',
          sizeBytes: gen.sizeBytes,
          kind: 'document',
          mimeType: gen.mimeType,
          dataBase64: gen.base64,
        },
      ],
    },
  ]);
  assert.equal(found?.id, 'att-2');

  const outcome = await executeOfficeEditDocumentTool({
    toolName: 'edit_document',
    args: {
      operations: [{ op: 'style_text', find: 'IF и перенос строк:', color: 'red', bold: true }],
    },
    readBinaryBase64: async () =>
      found?.dataBase64
        ? { base64: found.dataBase64, fileName: found.name, mimeType: found.mimeType }
        : null,
  });

  assert.equal(outcome.result.status, 'ok');
  assert.equal(outcome.attachment?.name, 'task_414711.docx');
  assert.ok(outcome.attachment?.dataBase64);
});

test('shouldPreserveChatStepBeforeContinuing preserves real intermediate commentary after nudges/tools but keeps silent tool steps compact', async () => {
  const { shouldPreserveChatStepBeforeContinuing } = await import('./agentSupervisor');
  assert.equal(
    shouldPreserveChatStepBeforeContinuing({
      visibleText: 'Сейчас проверю задачу и обновлю документ.',
      toolCallCount: 0,
      hasIssueLabel: true,
    }),
    true,
  );
  assert.equal(
    shouldPreserveChatStepBeforeContinuing({
      visibleText: 'Сначала посмотрю пользователей:',
      toolCallCount: 1,
      hasIssueLabel: false,
    }),
    true,
  );
  assert.equal(
    shouldPreserveChatStepBeforeContinuing({
      visibleText: '   ',
      toolCallCount: 2,
      hasIssueLabel: false,
    }),
    false,
  );
  assert.equal(
    shouldPreserveChatStepBeforeContinuing({
      visibleText: '',
      toolCallCount: 0,
      hasIssueLabel: true,
    }),
    false,
  );
});

