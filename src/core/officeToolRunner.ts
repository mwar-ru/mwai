import type { AttachmentItem } from '../types/mwai';
import type { AgentToolExecutionResult } from './agentLoop';
import { formatAttachmentSize } from './attachmentsSearch';
import {
  base64ToBytes,
  detectGeneratableDocumentFormat,
  extractDocumentContent,
  generateOfficeDocument,
  isRichOfficeDocumentPath,
  type DocumentSectionSpec,
  type DocumentSheetSpec,
  type DocumentSlideSpec,
} from './officeDocuments';
import {
  editOfficeDocument,
  type OfficeDocumentEditOperation,
  type OfficeImageResolver,
} from './officeDocumentEditor';

export function buildChatOfficeToolPromptLine(
  hasLinkedProject = false,
  authorizedOriginalFiles: string[] = [],
): string {
  const projectHint = hasLinkedProject
    ? '\n- При подключённом проекте можно добавить "save_to_project": true и относительный "path" (например "docs/report.docx"), чтобы сохранить файл и в папку проекта.'
    : '';
  const origHint =
    authorizedOriginalFiles.length > 0
      ? `\n- Пользователь разрешил прямое редактирование оригиналов на диске для файлов: ${authorizedOriginalFiles.map((f) => `«${f}»`).join(', ')}. При вызове edit_document / edit_file для них без output_file_name правки запишутся напрямую в оригинал (с резервной копией для отката).`
      : '';
  return [
    `Доступны встроенные инструменты для файлов и документов (используй только когда пользователь просит прочитать структуру/страницы, создать, отредактировать или упаковать файлы):`,
    `- Чтение документа/PDF/таблицы в чате: <tool_call>{"name": "read_document", "args": {"file_name": "имя_файла (опц., по умолчанию последний документ)", "pages": "1-10 (опц. для PDF)", "sheet": "имя листа (опц. для XLSX)", "include_structure": true, "max_chars": 24000}}</tool_call> — извлекает текст/таблицы; с include_structure: true для DOCX выводит 1-based индексы [P#]/[T#] для точных правок.`,
    `- Создание нового офисного документа/PDF: <tool_call>{"name": "generate_document", "args": {"format": "docx|xlsx|pptx|pdf|csv", "file_name": "report.docx", "title": "Заголовок", "markdown": "текст/таблицы в Markdown (поддерживается цвет, шрифт и выделение: <span style=\\"color:red; font-family:Roboto\\">...</span>, **жирный**, *курсив*, <mark>...</mark>)", "sheets": [{"name": "Лист 1", "headers": [...], "rows": [...]}], "slides": [{"title": "...", "bullets": [...], "notes": "..."}]}}</tool_call>`,
    `- Точечное редактирование офисного файла (DOCX, XLSX, PPTX, ODT, ODS, ODP, CSV/TSV — сохраняет стили соседних фрагментов, переносы, табы, ссылки, таблицы, формулы и макет; нумерация paragraph_index, table_index, row, col, slide и occurrence с 1): <tool_call>{"name": "edit_document", "args": {"file_name": "имя_файла.docx (опц.)", "output_file_name": "опц. новое имя (не передавай, если нужно обновить оригинал)", "operations": [{"op": "style_text", "find": "фрагмент", "match": "опц. фильтр абзаца", "paragraph_index": 1, "occurrence": 1, "word_boundary": true, "color": "red", "background": "#FF0000", "clear_background": false, "bold": true, "italic": false, "underline": false, "strike": false, "font_family": "Roboto", "font_size": 12}, {"op": "replace_text", "find": "старый", "replace": "новый", "occurrence": 1}, {"op": "insert_image", "image_name": "имя_прикреплённого_скриншота.png", "after": "опц. абзац-якорь", "width_px": 480, "caption": "опц. подпись"}, {"op": "set_table_cell", "table_index": 1, "row": 2, "col": 1, "value": "..."}, {"op": "style_table_cell", "table_index": 1, "row": 2, "col": 1, "color": "red", "background": "#FEE2E2"}, {"op": "append_paragraph", "text": "..."}, {"op": "set_cell", "sheet": "Лист1", "cell": "B2", "value": 42, "color": "red", "bold": true, "font_family": "Roboto"}, {"op": "append_row", "sheet": "Лист1", "values": [...]}, {"op": "set_slide_title", "slide": 1, "title": "..."}]}}</tool_call> — для снятия стиля передавай явные false (bold: false, italic: false, clear_background: true); все правки одного документа лучше передавать в одном вызове.`,
    `- Создание и редактирование обычных текстовых/кодовых файлов (.txt, .md, .json, .yaml, .xml, .html, .sql, .py, .ts, .srt и др.): <tool_call>{"name": "generate_text_file", "args": {"file_name": "notes.md", "content": "..."}}</tool_call> и <tool_call>{"name": "edit_file", "args": {"file_name": "имя_файла (опц.)", "output_file_name": "опц.", "operations": [{"op": "replace", "find": "старое", "replace": "новое", "occurrence": 1}, {"op": "replace_lines", "start_line": 10, "end_line": 12, "content": "..."}, {"op": "insert_after", "find": "якорь", "content": "\\n..."}, {"op": "delete_lines", "start_line": 5, "end_line": 6}, {"op": "append", "content": "..."}]}}</tool_call>`,
    `- Упаковка нескольких файлов в ZIP-архив: <tool_call>{"name": "create_zip", "args": {"archive_name": "bundle.zip", "files": ["file1.docx", "file2.json"]}}</tool_call>`,
  ].join('\n') + projectHint + origHint;
}

export function isOfficeGenerateToolName(toolName: string): boolean {
  const clean = toolName.trim();
  return (
    clean === 'project_generate_document' ||
    clean === 'generate_document' ||
    clean === 'create_document'
  );
}

export function isOfficeEditToolName(toolName: string): boolean {
  const clean = toolName.trim();
  return (
    clean === 'project_edit_document' ||
    clean === 'edit_document' ||
    clean === 'update_document'
  );
}

export function isOfficeReadToolCall(
  toolName: string,
  args?: Record<string, unknown>,
): boolean {
  const clean = toolName.trim();
  if (clean === 'project_read_document' || clean === 'read_document') return true;
  if (clean === 'project_read_file') {
    const p = typeof args?.path === 'string' ? args.path.trim() : '';
    return Boolean(p) && isRichOfficeDocumentPath(p);
  }
  return false;
}

export async function executeOfficeReadDocumentTool(params: {
  toolName: string;
  args: Record<string, unknown>;
  readBinaryBase64: (relativePath: string) => Promise<{ base64: string; sizeBytes?: number } | null>;
}): Promise<AgentToolExecutionResult> {
  const relPath = String(params.args?.path ?? params.args?.file ?? '').trim();
  if (!relPath) {
    return {
      status: 'error',
      tool_name: params.toolName,
      summary: 'Не указан путь к документу',
      output: 'Передайте параметр "path" с относительным путём к PDF или офисному документу.',
    };
  }
  try {
    const loaded = await params.readBinaryBase64(relPath);
    if (!loaded || !loaded.base64) {
      return {
        status: 'error',
        tool_name: params.toolName,
        summary: `Файл не найден или недоступен: ${relPath}`,
        output: `Не удалось прочитать бинарный файл "${relPath}". Проверьте путь через project_list_files или project_glob.`,
      };
    }
    const bytes = base64ToBytes(loaded.base64);
    const pages = typeof params.args?.pages === 'string' ? params.args.pages : undefined;
    const sheet = typeof params.args?.sheet === 'string' ? params.args.sheet : undefined;
    const maxChars =
      typeof params.args?.max_chars === 'number' && Number.isFinite(params.args.max_chars)
        ? params.args.max_chars
        : 24_000;
    const maxRows =
      typeof params.args?.max_rows === 'number' && Number.isFinite(params.args.max_rows)
        ? params.args.max_rows
        : 250;

    const includeStructure = Boolean(params.args?.include_structure ?? params.args?.includeStructure);

    const extracted = await extractDocumentContent(bytes, relPath, {
      pages,
      sheet,
      maxChars,
      maxRowsPerSheet: maxRows,
      includeStructure,
    });
    const sizeNote = formatAttachmentSize(loaded.sizeBytes ?? bytes.byteLength);
    return {
      status: 'ok',
      tool_name: params.toolName,
      summary: `Прочитан ${extracted.summary} (${relPath}, ${sizeNote})`,
      output: `Файл: ${relPath} (${extracted.summary}, ${sizeNote})\n\n${extracted.text}`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      status: 'error',
      tool_name: params.toolName,
      summary: `Ошибка разбора документа ${relPath}`,
      output: `Не удалось извлечь содержимое "${relPath}": ${msg}`,
    };
  }
}

export interface OfficeGenerateToolOutcome {
  result: AgentToolExecutionResult;
  attachment?: AttachmentItem;
  writtenPath?: string;
}

export async function executeOfficeGenerateDocumentTool(params: {
  toolName: string;
  args: Record<string, unknown>;
  /** Provided in Agent mode to write the file into the project folder. */
  writeBinaryBase64?: (relativePath: string, base64: string) => Promise<void>;
}): Promise<OfficeGenerateToolOutcome> {
  const args = params.args ?? {};
  const rawPath = String(args.path ?? args.file_name ?? args.fileName ?? '').trim();
  const rawFormat = String(args.format ?? '').trim();
  const detectedFmt = detectGeneratableDocumentFormat(rawFormat || rawPath);

  if (!detectedFmt) {
    return {
      result: {
        status: 'error',
        tool_name: params.toolName,
        summary: 'Не указан формат документа',
        output:
          'Укажите формат (docx, xlsx, pptx, pdf или csv) в параметре "format" или расширении "path"/"file_name".',
      },
    };
  }

  try {
    const generated = await generateOfficeDocument({
      format: detectedFmt,
      fileName: rawPath || undefined,
      title: typeof args.title === 'string' ? args.title : undefined,
      subtitle: typeof args.subtitle === 'string' ? args.subtitle : undefined,
      author: typeof args.author === 'string' ? args.author : undefined,
      markdown: typeof args.markdown === 'string' ? args.markdown : undefined,
      content: typeof args.content === 'string' ? args.content : undefined,
      sections: Array.isArray(args.sections) ? (args.sections as DocumentSectionSpec[]) : undefined,
      sheets: Array.isArray(args.sheets) ? (args.sheets as DocumentSheetSpec[]) : undefined,
      slides: Array.isArray(args.slides) ? (args.slides as DocumentSlideSpec[]) : undefined,
      headers: Array.isArray(args.headers) ? (args.headers as string[]) : undefined,
      rows: Array.isArray(args.rows)
        ? (args.rows as Array<Array<string | number | boolean | null | undefined>>)
        : undefined,
    });

    let writtenPath: string | undefined;
    if (params.writeBinaryBase64) {
      const targetRelPath =
        rawPath && /\.[a-z0-9]{2,5}$/i.test(rawPath)
          ? rawPath.replace(/^[/\\]+/, '')
          : rawPath
            ? `${rawPath.replace(/^[/\\]+/, '')}.${generated.format}`
            : generated.fileName;
      await params.writeBinaryBase64(targetRelPath, generated.base64);
      writtenPath = targetRelPath;
    }

    const dataUrl = `data:${generated.mimeType};base64,${generated.base64}`;
    const attachment: AttachmentItem = {
      id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: generated.fileName,
      sizeBytes: generated.sizeBytes,
      kind: generated.format === 'pdf' ? 'pdf' : 'document',
      mimeType: generated.mimeType,
      dataBase64: generated.base64,
      dataUrl,
      skipBinaryForLlm: true,
      previewText: `${generated.summary} · ${formatAttachmentSize(generated.sizeBytes)}`,
    };

    const locationNote = writtenPath
      ? `Файл сохранён в проект: ${writtenPath}`
      : `Файл «${generated.fileName}» прикреплён к сообщению для скачивания`;

    return {
      result: {
        status: 'ok',
        tool_name: params.toolName,
        summary: `Создан ${generated.summary} (${writtenPath || generated.fileName}, ${formatAttachmentSize(generated.sizeBytes)})`,
        output: `${locationNote}\nФормат: ${generated.formatLabel}\nРазмер: ${formatAttachmentSize(generated.sizeBytes)} (${generated.summary}).`,
      },
      attachment,
      writtenPath,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      result: {
        status: 'error',
        tool_name: params.toolName,
        summary: `Ошибка генерации документа (${detectedFmt})`,
        output: `Не удалось создать документ: ${msg}`,
      },
    };
  }
}

export interface OfficeEditToolOutcome {
  result: AgentToolExecutionResult;
  attachment?: AttachmentItem;
  writtenPath?: string;
}

const EDITABLE_OFFICE_EXT_RE = /\.(docx|xlsx|pptx|odt|ods|odp|csv|tsv)$/i;

/**
 * Finds the most relevant editable office attachment in a chat message history
 * by explicit id / file_name / path, or falls back to the latest editable office attachment.
 */
export function findChatEditableAttachment(
  messages: Array<{ attachments?: AttachmentItem[] }>,
  hint?: { attachmentId?: string; fileName?: string },
): AttachmentItem | null {
  const all: AttachmentItem[] = [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const atts = messages[i]?.attachments;
    if (!atts || atts.length === 0) continue;
    for (let j = atts.length - 1; j >= 0; j -= 1) {
      all.push(atts[j]);
    }
  }
  if (all.length === 0) return null;

  const targetId = hint?.attachmentId?.trim();
  if (targetId) {
    const byId = all.find((a) => a.id === targetId);
    if (byId) return byId;
  }

  const targetName = hint?.fileName?.trim().replace(/^[/\\]+/, '');
  if (targetName) {
    const lowerTarget = targetName.toLowerCase();
    const baseTarget = lowerTarget.split(/[/\\]/).pop() || lowerTarget;
    const exact = all.find((a) => a.name.toLowerCase() === lowerTarget || a.name.toLowerCase() === baseTarget);
    if (exact) return exact;
    const partial = all.find(
      (a) =>
        a.name.toLowerCase().includes(baseTarget) ||
        (a.diskPath && a.diskPath.toLowerCase().endsWith(baseTarget)),
    );
    if (partial) return partial;
    // Handle filenames containing unexpanded template variables like "report {{date.now_df(...)}}.docx"
    if (baseTarget.includes('{{')) {
      const prefix = baseTarget.slice(0, baseTarget.indexOf('{{')).trim();
      const extMatch = baseTarget.match(/(\.[a-z0-9]{2,5})$/i);
      const ext = extMatch ? extMatch[1].toLowerCase() : '';
      if (prefix.length >= 3) {
        const byPrefix = all.find((a) => {
          const lower = a.name.toLowerCase();
          return lower.startsWith(prefix) && (!ext || lower.endsWith(ext));
        });
        if (byPrefix) return byPrefix;
      }
    }
  }

  return all.find((a) => EDITABLE_OFFICE_EXT_RE.test(a.name)) ?? null;
}

const READABLE_DOC_EXT_RE = /\.(pdf|docx|xlsx|pptx|odt|ods|odp|rtf|epub|csv|tsv)$/i;

export function findChatReadableAttachment(
  messages: Array<{ attachments?: AttachmentItem[] }>,
  hint?: { attachmentId?: string; fileName?: string },
): AttachmentItem | null {
  const all: AttachmentItem[] = [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const atts = messages[i]?.attachments;
    if (!atts || atts.length === 0) continue;
    for (let j = atts.length - 1; j >= 0; j -= 1) {
      all.push(atts[j]);
    }
  }
  if (all.length === 0) return null;
  if (hint?.attachmentId?.trim()) {
    const byId = all.find((a) => a.id === hint.attachmentId!.trim());
    if (byId) return byId;
  }
  const targetName = hint?.fileName?.trim().replace(/^[/\\]+/, '');
  if (targetName) {
    const lowerTarget = targetName.toLowerCase();
    const baseTarget = lowerTarget.split(/[/\\]/).pop() || lowerTarget;
    const exact = all.find(
      (a) =>
        a.name.toLowerCase() === lowerTarget ||
        a.name.toLowerCase() === baseTarget ||
        (a.sourceDiskPath && a.sourceDiskPath.toLowerCase() === lowerTarget),
    );
    if (exact) return exact;
    const partial = all.find(
      (a) =>
        a.name.toLowerCase().includes(baseTarget) ||
        (a.diskPath && a.diskPath.toLowerCase().endsWith(baseTarget)) ||
        (a.sourceDiskPath && a.sourceDiskPath.toLowerCase().endsWith(baseTarget)),
    );
    if (partial) return partial;
  }
  return all.find((a) => a.kind === 'pdf' || READABLE_DOC_EXT_RE.test(a.name)) ?? null;
}

export function findChatImageAttachment(
  messages: Array<{ attachments?: AttachmentItem[] }>,
  hint?: string,
): AttachmentItem | null {
  const images: AttachmentItem[] = [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const atts = messages[i]?.attachments;
    if (!atts || atts.length === 0) continue;
    for (let j = atts.length - 1; j >= 0; j -= 1) {
      if (atts[j].kind === 'image') images.push(atts[j]);
    }
  }
  if (images.length === 0) return null;
  const clean = (hint ?? '').trim().toLowerCase();
  if (clean) {
    const base = clean.split(/[/\\]/).pop() || clean;
    const exact = images.find((a) => a.name.toLowerCase() === clean || a.name.toLowerCase() === base);
    if (exact) return exact;
    const partial = images.find((a) => a.name.toLowerCase().includes(base));
    if (partial) return partial;
  }
  return images[0];
}

export async function executeOfficeEditDocumentTool(params: {
  toolName: string;
  args: Record<string, unknown>;
  /** Reads source document base64 by relative path (Agent mode) or chat attachment lookup (Chat mode). */
  readBinaryBase64: (
    sourceHint: string,
  ) => Promise<{ base64: string; fileName: string; mimeType?: string; sizeBytes?: number } | null>;
  /** Optional writer for saving the updated binary back into the project folder. */
  writeBinaryBase64?: (relativePath: string, base64: string) => Promise<void>;
  /** Optional image resolver for DOCX `insert_image` operations. */
  resolveImage?: OfficeImageResolver;
}): Promise<OfficeEditToolOutcome> {
  const args = params.args ?? {};
  const rawSourcePath = String(
    args.path ?? args.file_name ?? args.fileName ?? args.file ?? '',
  ).trim();
  const rawOutputPath = String(
    args.output_path ?? args.outputPath ?? args.output_file_name ?? args.outputFileName ?? '',
  ).trim();
  const rawOperations = Array.isArray(args.operations)
    ? (args.operations as OfficeDocumentEditOperation[])
    : Array.isArray(args.edits)
      ? (args.edits as OfficeDocumentEditOperation[])
      : [];

  if (rawOperations.length === 0) {
    return {
      result: {
        status: 'error',
        tool_name: params.toolName,
        summary: 'Не переданы операции редактирования',
        output:
          'Передайте непустой массив "operations" (например [{"op": "style_text", "find": "...", "color": "red"}, {"op": "replace_text", "find": "...", "replace": "..."}]).',
      },
    };
  }

  try {
    const loaded = await params.readBinaryBase64(rawSourcePath);
    if (!loaded || !loaded.base64) {
      return {
        result: {
          status: 'error',
          tool_name: params.toolName,
          summary: `Исходный документ не найден${rawSourcePath ? `: ${rawSourcePath}` : ''}`,
          output: rawSourcePath
            ? `Не удалось прочитать исходный документ «${rawSourcePath}». Проверьте имя файла или путь.`
            : 'В истории не найден офисный документ (DOCX/XLSX/PPTX/ODT/ODS/ODP/CSV) для редактирования. Укажите параметр "path" / "file_name" или сначала прикрепите/создайте файл.',
        },
      };
    }

    const sourceBytes = base64ToBytes(loaded.base64);
    const outFileName = rawOutputPath
      ? rawOutputPath.split(/[/\\]/).pop() || loaded.fileName
      : loaded.fileName;

    const edited = await editOfficeDocument({
      bytes: sourceBytes,
      fileName: outFileName,
      mimeType: loaded.mimeType,
      operations: rawOperations,
      resolveImage: params.resolveImage,
    });

    let writtenPath: string | undefined;
    if (params.writeBinaryBase64) {
      const targetRelPath = (rawOutputPath || rawSourcePath || edited.fileName).replace(
        /^[/\\]+/,
        '',
      );
      await params.writeBinaryBase64(targetRelPath, edited.base64);
      writtenPath = targetRelPath;
    }

    const dataUrl = `data:${edited.mimeType};base64,${edited.base64}`;
    const opsSummary =
      edited.operationSummaries.length > 0
        ? edited.operationSummaries.join('; ')
        : `применено операций: ${edited.appliedCount}`;
    const structuredDiffText = [
      `Документ: ${edited.fileName} (${edited.formatLabel})`,
      `Применено операций: ${edited.appliedCount}`,
      '',
      ...edited.operationSummaries.map((s, idx) => `+ ${idx + 1}. ${s}`),
      ...(edited.warnings.length > 0
        ? ['', 'Предупреждения:', ...edited.warnings.map((w) => `! ${w}`)]
        : []),
    ].join('\n');

    const attachment: AttachmentItem = {
      id: `doc-edit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: edited.fileName,
      sizeBytes: edited.sizeBytes,
      kind: 'document',
      mimeType: edited.mimeType,
      dataBase64: edited.base64,
      dataUrl,
      skipBinaryForLlm: true,
      previewText: `${edited.formatLabel} · обновлено (${edited.appliedCount}) · ${formatAttachmentSize(edited.sizeBytes)}`,
      changeSummary: opsSummary,
      diffText: structuredDiffText,
    };

    const locationNote = writtenPath
      ? `Документ обновлён в проекте: ${writtenPath}`
      : `Обновлённый файл «${edited.fileName}» прикреплён к сообщению`;
    const warningsNote =
      edited.warnings.length > 0
        ? `\nПредупреждения:\n- ${edited.warnings.join('\n- ')}`
        : '';

    return {
      result: {
        status: 'ok',
        tool_name: params.toolName,
        summary: `Обновлён ${edited.formatLabel} (${writtenPath || edited.fileName}, правок: ${edited.appliedCount}, ${formatAttachmentSize(edited.sizeBytes)})`,
        output: `${locationNote}\nФормат: ${edited.formatLabel}\nРазмер: ${formatAttachmentSize(edited.sizeBytes)}\nИзменения: ${opsSummary}${warningsNote}`,
      },
      attachment,
      writtenPath,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      result: {
        status: 'error',
        tool_name: params.toolName,
        summary: `Ошибка редактирования документа${rawSourcePath ? ` (${rawSourcePath})` : ''}`,
        output: `Не удалось отредактировать документ: ${msg}`,
      },
    };
  }
}
