import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  detectGeneratableDocumentFormat,
  detectOfficeDocumentFormat,
  extractDocumentContent,
  generateOfficeDocument,
  isRichOfficeDocumentPath,
  parseMarkdownToDocumentSections,
  parseMarkdownToSlides,
} from './officeDocuments';
import {
  buildChatOfficeToolPromptLine,
  executeOfficeGenerateDocumentTool,
  executeOfficeReadDocumentTool,
  isOfficeGenerateToolName,
  isOfficeReadToolCall,
} from './officeToolRunner';
import { buildAgentToolsSpec } from './agentLoop';

test('detectOfficeDocumentFormat and isRichOfficeDocumentPath classify office formats accurately', () => {
  assert.equal(detectOfficeDocumentFormat('report.PDF'), 'pdf');
  assert.equal(detectOfficeDocumentFormat('contract.docx'), 'docx');
  assert.equal(detectOfficeDocumentFormat('budget.xlsx'), 'xlsx');
  assert.equal(detectOfficeDocumentFormat('deck.pptx'), 'pptx');
  assert.equal(detectOfficeDocumentFormat('letter.odt'), 'odt');
  assert.equal(detectOfficeDocumentFormat('table.ods'), 'ods');
  assert.equal(detectOfficeDocumentFormat('slides.odp'), 'odp');
  assert.equal(detectOfficeDocumentFormat('memo.rtf'), 'rtf');
  assert.equal(detectOfficeDocumentFormat('book.epub'), 'epub');
  assert.equal(detectOfficeDocumentFormat('data.csv'), 'csv');
  assert.equal(detectOfficeDocumentFormat('main.ts'), null);

  assert.equal(isRichOfficeDocumentPath('report.pdf'), true);
  assert.equal(isRichOfficeDocumentPath('spec.docx'), true);
  assert.equal(isRichOfficeDocumentPath('data.csv'), false);
  assert.equal(detectGeneratableDocumentFormat('word'), 'docx');
  assert.equal(detectGeneratableDocumentFormat('excel'), 'xlsx');
  assert.equal(detectGeneratableDocumentFormat('report.pptx'), 'pptx');
  assert.equal(detectGeneratableDocumentFormat('invoice.pdf'), 'pdf');
});

test('DOCX roundtrip preserves Cyrillic headings, bullets, and tables', async () => {
  const gen = await generateOfficeDocument({
    format: 'docx',
    fileName: 'Отчет.docx',
    title: 'Квартальный отчёт',
    subtitle: 'Подразделение разработки',
    sections: [
      {
        heading: 'Основные итоги',
        level: 2,
        paragraphs: ['Запущен релиз **v0.7.5** с поддержкой офисных документов.'],
        bullets: ['Чтение PDF, DOCX, XLSX, PPTX', 'Генерация документов с кириллицей'],
        table: {
          headers: ['Показатель', 'Значение'],
          rows: [
            ['Скорость', '120 мс'],
            ['Покрытие тестами', '100%'],
          ],
        },
      },
    ],
  });

  assert.equal(gen.fileName, 'Отчет.docx');
  assert.ok(gen.bytes.byteLength > 500);

  const extracted = await extractDocumentContent(gen.bytes, gen.fileName);
  assert.equal(extracted.format, 'docx');
  assert.match(extracted.text, /Квартальный отчёт/);
  assert.match(extracted.text, /Основные итоги/);
  assert.match(extracted.text, /v0\.7\.5/);
  assert.match(extracted.text, /Показатель \| Значение/);
  assert.match(extracted.text, /Скорость \| 120 мс/);
});

test('XLSX roundtrip preserves multiple sheets, numbers, Cyrillic strings, and sheet filter', async () => {
  const gen = await generateOfficeDocument({
    format: 'xlsx',
    fileName: 'sales',
    sheets: [
      {
        name: 'Продажи 2026',
        headers: ['Товар', 'Кол-во', 'Сумма'],
        rows: [
          ['Ноутбук', 3, 270000],
          ['Монитор', 5, 125000],
          ['Итого', '=SUM(B2:B3)', '=SUM(C2:C3)'],
        ],
      },
      {
        name: 'Сводка',
        headers: ['Регион', 'Активен'],
        rows: [['Москва', true]],
      },
    ],
  });

  assert.equal(gen.fileName, 'sales.xlsx');
  const full = await extractDocumentContent(gen.bytes, gen.fileName);
  assert.equal(full.format, 'xlsx');
  assert.deepEqual(full.metadata.sheetNames, ['Продажи 2026', 'Сводка']);
  assert.match(full.text, /Ноутбук \| 3 \| 270000/);
  assert.match(full.text, /=SUM\(C2:C3\)/);
  assert.match(full.text, /Москва \| TRUE/);

  const filtered = await extractDocumentContent(gen.bytes, gen.fileName, { sheet: 'Сводка' });
  assert.match(filtered.text, /Москва/);
  assert.doesNotMatch(filtered.text, /Ноутбук/);
});

test('PPTX roundtrip preserves slides, tables, speaker notes, and page filter', async () => {
  const gen = await generateOfficeDocument({
    format: 'pptx',
    fileName: 'roadmap.pptx',
    slides: [
      {
        title: 'Дорожная карта mwai',
        subtitle: 'Релиз 0.7.5',
      },
      {
        title: 'Ключевые возможности',
        bullets: ['Локальное чтение документов', 'Генерация DOCX/XLSX/PPTX/PDF'],
        notes: 'Подчеркнуть нулевую нагрузку при старте',
      },
      {
        title: 'Метрики',
        table: {
          headers: ['Формат', 'Статус'],
          rows: [['PDF', 'Готово']],
        },
      },
    ],
  });

  const extracted = await extractDocumentContent(gen.bytes, gen.fileName);
  assert.equal(extracted.format, 'pptx');
  assert.equal(extracted.metadata.slideCount, 3);
  assert.match(extracted.text, /Дорожная карта mwai/);
  assert.match(extracted.text, /Локальное чтение документов/);
  assert.match(extracted.text, /Подчеркнуть нулевую нагрузку/);
  assert.match(extracted.text, /PDF \| Готово/);

  const onlySlide2 = await extractDocumentContent(gen.bytes, gen.fileName, { pages: '2' });
  assert.match(onlySlide2.text, /Ключевые возможности/);
  assert.doesNotMatch(onlySlide2.text, /Дорожная карта mwai/);
});

test('PDF roundtrip generates valid Cyrillic PDF and reads it back via pdfjs-dist', async () => {
  const gen = await generateOfficeDocument({
    format: 'pdf',
    fileName: 'summary.pdf',
    title: 'Техническая спецификация',
    markdown: [
      '## Архитектура',
      'Все модули загружаются лениво по требованию.',
      '',
      '- Нулевой оверхед на старте',
      '- Полная поддержка кириллицы',
      '',
      '| Формат | Чтение | Генерация |',
      '| --- | --- | --- |',
      '| PDF | Да | Да |',
    ].join('\n'),
  });

  assert.equal(gen.fileName, 'summary.pdf');
  assert.equal(new TextDecoder('ascii').decode(gen.bytes.subarray(0, 5)), '%PDF-');

  const extracted = await extractDocumentContent(gen.bytes, gen.fileName);
  assert.equal(extracted.format, 'pdf');
  assert.equal(extracted.metadata.pageCount, 1);
  assert.equal(extracted.metadata.likelyScannedPdf, false);
  assert.match(extracted.text, /Техническая спецификация/);
  assert.match(extracted.text, /Полная поддержка кириллицы/);
});

test('ODT, RTF, and CSV extract cleanly including Cyrillic escapes', async () => {
  // Minimal ODT
  const odtZip = new JSZip();
  odtZip.file(
    'content.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0">
  <office:body><office:text>
    <text:h text:outline-level="1">Заголовок ODT</text:h>
    <text:p>Обычный абзац текста.</text:p>
  </office:text></office:body>
</office:document-content>`,
  );
  const odtBytes = await odtZip.generateAsync({ type: 'uint8array' });
  const odtRes = await extractDocumentContent(odtBytes, 'doc.odt');
  assert.match(odtRes.text, /# Заголовок ODT/);
  assert.match(odtRes.text, /Обычный абзац текста/);

  // RTF with \uN Cyrillic Unicode escapes ("Привет")
  const rtfStr = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\uc1\\u1055?\\u1088?\\u1080?\\u1074?\\u1077?\\u1090? world\\par Line 2}';
  const rtfRes = await extractDocumentContent(new TextEncoder().encode(rtfStr), 'note.rtf');
  assert.match(rtfRes.text, /Привет world/);
  assert.match(rtfRes.text, /Line 2/);

  // CSV roundtrip
  const csvGen = await generateOfficeDocument({
    format: 'csv',
    fileName: 'export.csv',
    headers: ['Имя', 'Балл'],
    rows: [['Анна', 98]],
  });
  const csvRes = await extractDocumentContent(csvGen.bytes, csvGen.fileName);
  assert.match(csvRes.text, /Имя \| Балл/);
  assert.match(csvRes.text, /Анна \| 98/);
});

test('Markdown helpers parse sections and slides cleanly for local LLM resilience', () => {
  const sections = parseMarkdownToDocumentSections('# Заголовок\nАбзац 1\n- Пункт А\n- Пункт Б');
  assert.equal(sections.length, 1);
  assert.equal(sections[0].heading, 'Заголовок');
  assert.deepEqual(sections[0].bullets, ['Пункт А', 'Пункт Б']);

  const slides = parseMarkdownToSlides('## Слайд один\n- Факт 1\n---\n## Слайд два\n- Факт 2');
  assert.equal(slides.length, 2);
  assert.equal(slides[0].title, 'Слайд один');
  assert.equal(slides[1].title, 'Слайд два');
});

test('officeToolRunner executes generate + read roundtrip and intercepts project_read_file on rich office paths', async () => {
  assert.equal(isOfficeReadToolCall('project_read_document', { path: 'a.docx' }), true);
  assert.equal(isOfficeReadToolCall('project_read_file', { path: 'docs/report.pdf' }), true);
  assert.equal(isOfficeReadToolCall('project_read_file', { path: 'docs/spec.docx' }), true);
  assert.equal(isOfficeReadToolCall('project_read_file', { path: 'src/index.ts' }), false);
  assert.equal(isOfficeGenerateToolName('project_generate_document'), true);
  assert.equal(isOfficeGenerateToolName('generate_document'), true);
  assert.match(buildChatOfficeToolPromptLine(), /generate_document/);

  const virtualFs = new Map<string, string>();
  const genOutcome = await executeOfficeGenerateDocumentTool({
    toolName: 'project_generate_document',
    args: {
      path: 'docs/brief.docx',
      title: 'Проектная сводка',
      markdown: '## Цель\nПроверка инструмента генерации и чтения.',
    },
    writeBinaryBase64: async (relPath, b64) => {
      virtualFs.set(relPath, b64);
    },
  });

  assert.equal(genOutcome.result.status, 'ok');
  assert.equal(genOutcome.writtenPath, 'docs/brief.docx');
  assert.ok(genOutcome.attachment);
  assert.equal(genOutcome.attachment.kind, 'document');
  assert.equal(genOutcome.attachment.skipBinaryForLlm, true);
  assert.ok(virtualFs.has('docs/brief.docx'));

  const readRes = await executeOfficeReadDocumentTool({
    toolName: 'project_read_file',
    args: { path: 'docs/brief.docx' },
    readBinaryBase64: async (relPath) => {
      const b64 = virtualFs.get(relPath);
      return b64 ? { base64: b64 } : null;
    },
  });

  assert.equal(readRes.status, 'ok');
  assert.match(readRes.output, /Проектная сводка/);
  assert.match(readRes.output, /Проверка инструмента генерации и чтения/);
});

test('buildAgentToolsSpec respects officeDocumentToolsEnabled and read-only policies', () => {
  const enabledBuild = buildAgentToolsSpec({
    policy: 'build',
    officeDocumentToolsEnabled: true,
  });
  assert.match(enabledBuild, /project_read_document/);
  assert.match(enabledBuild, /project_generate_document/);

  const enabledPlan = buildAgentToolsSpec({
    policy: 'plan',
    officeDocumentToolsEnabled: true,
  });
  assert.match(enabledPlan, /project_read_document/);
  assert.doesNotMatch(enabledPlan, /project_generate_document/);

  const disabledBuild = buildAgentToolsSpec({
    policy: 'build',
    officeDocumentToolsEnabled: false,
  });
  assert.doesNotMatch(disabledBuild, /project_read_document/);
  assert.doesNotMatch(disabledBuild, /project_generate_document/);
});

