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

test('DOCX sequential style_text preserves sibling runs, spaces, OOXML rPr order, highlight+shd, occurrence, word_boundary, font_family, and explicit false resets', async () => {
  // Build a realistic DOCX mimicking a Word template with multiple colored runs, <w:lang/>, center alignment, and tabs
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:pPr><w:jc w:val="center"/></w:pPr>
      <w:r><w:rPr><w:b/><w:color w:val="1E4E79"/><w:lang w:val="ru-RU"/></w:rPr><w:t>IF и перенос строк:</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:rPr><w:color w:val="78350F"/><w:lang w:val="ru-RU"/></w:rPr><w:t xml:space="preserve">Ожидаемый результат - текст с переносом строки, либо значение переменной </w:t></w:r>
      <w:r><w:rPr><w:i/><w:color w:val="1E3A8A"/></w:rPr><w:t>mwar0</w:t></w:r>
      <w:r><w:rPr><w:color w:val="78350F"/></w:rPr><w:t xml:space="preserve"> и текст NOT CORRECT</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>Контекст: текст внутри строки</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>конец</w:t></w:r>
    </w:p>
    <w:sectPr/>
  </w:body>
</w:document>`,
  );
  zip.file(
    'word/footer1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:p><w:r><w:t>Нижний колонтитул шаблона</w:t></w:r></w:p>
</w:ftr>`,
  );
  const templateBytes = await zip.generateAsync({ type: 'uint8array' });

  // 1) Read with includeStructure: true — verify 1-based [P#] indices, tab preservation, and footer text
  const readRes = await extractDocumentContent(templateBytes, 'template.docx', {
    includeStructure: true,
  });
  assert.match(readRes.text, /\[P1\] IF и перенос строк:/);
  assert.match(readRes.text, /\[P2\] Ожидаемый результат - текст с переносом строки/);
  assert.match(readRes.text, /\[P3\] Контекст: текст внутри строки\tконец/);
  assert.match(readRes.text, /Нижний колонтитул шаблона/);

  // 2) Apply multiple sequential style_text operations on the same document & paragraph
  const edited = await editOfficeDocument({
    bytes: templateBytes,
    fileName: 'template_final.docx',
    operations: [
      {
        op: 'style_text',
        find: 'IF и перенос строк:',
        background: '#FF0000',
      },
      {
        op: 'style_text',
        match: 'Ожидаемый результат',
        find: 'текст',
        occurrence: 1,
        word_boundary: true,
        color: 'red',
        bold: true,
        italic: true,
      },
      {
        op: 'style_text',
        match: 'Ожидаемый результат',
        find: 'с',
        word_boundary: true,
        font_family: 'Roboto',
      },
    ],
  });

  assert.equal(edited.warnings.length, 0);
  const outZip = await JSZip.loadAsync(edited.bytes);
  const outXml = await outZip.file('word/document.xml')!.async('string');

  // Verify Paragraph 1 kept center alignment & blue text AND emitted highlight + shd BEFORE <w:lang>
  const paras = outXml.match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? [];
  assert.equal(paras.length, 3);
  assert.match(paras[0], /<w:jc w:val="center"\/>/);
  assert.match(paras[0], /<w:color w:val="1E4E79"\/>/);
  assert.match(paras[0], /<w:highlight w:val="red"\/>/);
  assert.match(paras[0], /<w:shd w:val="clear" w:color="auto" w:fill="FF0000"\/>/);
  assert.ok(
    paras[0].indexOf('<w:highlight w:val="red"/>') < paras[0].indexOf('<w:shd ') &&
      paras[0].indexOf('<w:shd ') < paras[0].indexOf('<w:lang '),
    'OOXML <w:rPr> children must follow ECMA-376 order (<w:highlight> < <w:shd> < <w:lang>)',
  );

  // Verify Paragraph 2: ONLY 1st "текст" is red+bold+italic, 2nd "текст" is untouched brown,
  // "mwar0" kept its italic blue style, standalone "с" got Roboto (NOT "строки"!), and ALL spaces are preserved
  const p2Extracted = await extractDocumentContent(edited.bytes, 'template_final.docx');
  assert.match(
    p2Extracted.text,
    /Ожидаемый результат - текст с переносом строки, либо значение переменной mwar0 и текст NOT CORRECT/,
  );
  assert.match(paras[1], /<w:rPr><w:b\/><w:bCs\/><w:i\/><w:iCs\/><w:color w:val="DC2626"\/><w:lang w:val="ru-RU"\/><\/w:rPr><w:t>текст<\/w:t>/);
  assert.match(paras[1], /<w:rPr><w:rFonts w:ascii="Roboto" w:hAnsi="Roboto" w:cs="Roboto" w:eastAsia="Roboto"\/><w:color w:val="78350F"\/><w:lang w:val="ru-RU"\/><\/w:rPr><w:t>с<\/w:t>/);
  assert.match(paras[1], /<w:rPr><w:i\/><w:color w:val="1E3A8A"\/><\/w:rPr><w:t>mwar0<\/w:t>/);
  assert.match(paras[1], /<w:t xml:space="preserve"> и текст NOT CORRECT<\/w:t>/);
  assert.match(paras[1], /<w:t xml:space="preserve"> переносом строки/);
  // Ensure 2nd "текст" remained inside the untouched brown run
  assert.doesNotMatch(paras[1], /<w:color w:val="DC2626"[^>]*\/>[^<]*<\/w:rPr><w:t[^>]*>[^<]*NOT CORRECT/);

  // Verify tab in paragraph 3 survived
  assert.match(paras[2], /<w:tab\/>/);

  // 3) Verify explicit false resets (bold: false, italic: false, clear_background: true)
  const resetEdited = await editOfficeDocument({
    bytes: edited.bytes,
    fileName: 'template_reset.docx',
    operations: [
      {
        op: 'style_text',
        find: 'IF и перенос строк:',
        bold: false,
        clear_background: true,
      },
      {
        op: 'style_text',
        match: 'Ожидаемый результат',
        find: 'текст',
        occurrence: -1,
        bold: false,
        color: 'black',
      },
    ],
  });
  assert.equal(resetEdited.warnings.length, 0);
  const resetZip = await JSZip.loadAsync(resetEdited.bytes);
  const resetXml = await resetZip.file('word/document.xml')!.async('string');
  const resetParas = resetXml.match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? [];
  const resetPara0 = resetParas[0] ?? '';
  const resetPara1 = resetParas[1] ?? '';
  assert.ok(resetPara0);
  assert.ok(resetPara1);
  assert.doesNotMatch(resetPara0, /<w:highlight\b/);
  assert.doesNotMatch(resetPara0, /<w:shd\b/);
  assert.match(resetPara0, /<w:b w:val="0"\/>/);
  assert.match(resetPara1, /<w:b w:val="0"\/><w:bCs w:val="0"\/><w:color w:val="0F172A"\/><\/w:rPr><w:t>текст<\/w:t>/);
});

test('XLSX and PPTX edit_document support font_family and explicit boolean style resets', async () => {
  const xlsx = await generateOfficeDocument({
    format: 'xlsx',
    fileName: 'fonts.xlsx',
    sheets: [{ name: 'Data', headers: ['Word'], rows: [['Привет']] }],
  });
  const xlsxEdited = await editOfficeDocument({
    bytes: xlsx.bytes,
    fileName: 'fonts.xlsx',
    operations: [
      { op: 'set_cell', sheet: 'Data', cell: 'A2', value: 'Привет', font_family: 'Roboto', font_size: 14, bold: true },
    ],
  });
  const xlsxZip = await JSZip.loadAsync(xlsxEdited.bytes);
  const stylesXml = await xlsxZip.file('xl/styles.xml')!.async('string');
  assert.match(stylesXml, /<name val="Roboto"\/>/);
  assert.match(stylesXml, /<sz val="14"\/>/);

  const pptx = await generateOfficeDocument({
    format: 'pptx',
    fileName: 'fonts.pptx',
    slides: [{ title: 'Заголовок', bullets: ['Пункт 1'] }],
  });
  const pptxEdited = await editOfficeDocument({
    bytes: pptx.bytes,
    fileName: 'fonts.pptx',
    operations: [
      { op: 'style_text', slide: 1, find: 'Заголовок', font_family: 'Roboto', bold: false, color: 'red' },
    ],
  });
  const pptxZip = await JSZip.loadAsync(pptxEdited.bytes);
  const slide1Xml = await pptxZip.file('ppt/slides/slide1.xml')!.async('string');
  assert.match(slide1Xml, /<a:latin typeface="Roboto"\/>/);
  assert.match(slide1Xml, /b="0"/);
  assert.match(slide1Xml, /<a:srgbClr val="DC2626"\/>/);
});

test('findChatEditableAttachment matches filenames with unexpanded template variables', async () => {
  const { findChatEditableAttachment } = await import('./officeToolRunner');
  const found = findChatEditableAttachment(
    [
      {
        attachments: [
          {
            id: 'tpl-1',
            name: 'Миша Ник основной шаблон 29.12.2026 10_58_12.docx',
            sizeBytes: 1234,
            kind: 'document',
            mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          },
        ],
      },
    ],
    {
      fileName: 'Миша Ник основной шаблон {{date.now_df(d_.m_.Y H__i__s)}}.docx',
    },
  );
  assert.equal(found?.id, 'tpl-1');
});

test('PPTX extractDocumentContent follows presentation.xml slide order', async () => {
  const gen = await generateOfficeDocument({
    format: 'pptx',
    fileName: 'order.pptx',
    slides: [
      { title: 'Первый', bullets: ['A'] },
      { title: 'Второй', bullets: ['B'] },
    ],
  });
  // Reverse slide order inside ppt/presentation.xml without renaming slide files
  const zip = await JSZip.loadAsync(gen.bytes);
  let presXml = await zip.file('ppt/presentation.xml')!.async('string');
  const sldIds = presXml.match(/<p:sldId\b[^>]*\/>/g) ?? [];
  assert.equal(sldIds.length, 2);
  presXml = presXml.replace(/<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>/, `<p:sldIdLst>${sldIds[1]}${sldIds[0]}</p:sldIdLst>`);
  zip.file('ppt/presentation.xml', presXml);
  const reorderedBytes = await zip.generateAsync({ type: 'uint8array' });

  const read = await extractDocumentContent(reorderedBytes, 'order.pptx');
  assert.ok(read.text.indexOf('Второй') < read.text.indexOf('Первый'));
});

test('DOCX insert_image embeds PNG media, relationship, content type, and drawing XML with caption', async () => {
  const generated = await generateOfficeDocument({
    format: 'docx',
    fileName: 'with-img.docx',
    markdown: '# Отчёт\n\nЗдесь ниже будет скриншот.',
  });
  // Valid 1x1 PNG bytes (base64)
  const png1x1Base64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

  const edited = await editOfficeDocument({
    bytes: generated.bytes,
    fileName: 'with-img.docx',
    operations: [
      {
        op: 'insert_image',
        image_name: 'chart.png',
        after: 'Здесь ниже будет скриншот',
        width_px: 320,
        caption: 'Рис. 1 — График показателей',
      },
    ],
    resolveImage: async (hint) =>
      hint.includes('chart') ? { base64: png1x1Base64, mimeType: 'image/png', name: 'chart.png' } : null,
  });

  assert.equal(edited.warnings.length, 0);
  assert.equal(edited.appliedCount, 1);

  const zip = await JSZip.loadAsync(edited.bytes);
  assert.ok(zip.file('word/media/image1.png'), 'Image binary should be stored under word/media/');
  const ctXml = await zip.file('[Content_Types].xml')!.async('string');
  assert.match(ctXml, /Extension="png"/i);
  const relsXml = await zip.file('word/_rels/document.xml.rels')!.async('string');
  assert.match(relsXml, /Target="media\/image1\.png"/);
  const docXml = await zip.file('word/document.xml')!.async('string');
  assert.match(docXml, /<w:drawing>/);
  assert.match(docXml, /<wp:extent cx="3048000" cy="3048000"\/>/);
  assert.match(docXml, /Рис\. 1 — График показателей/);
});


