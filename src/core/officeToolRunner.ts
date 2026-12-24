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

export function buildChatOfficeToolPromptLine(): string {
  return 'Доступна генерация офисных файлов (используй только когда пользователь просит создать/сохранить/экспортировать документ, таблицу, презентацию или PDF): <tool_call>{"name": "generate_document", "args": {"format": "docx|xlsx|pptx|pdf|csv", "file_name": "report.docx", "title": "Заголовок", "markdown": "текст/таблицы в Markdown", "sheets": [{"name": "Лист 1", "headers": [...], "rows": [...]}], "slides": [{"title": "...", "bullets": [...], "notes": "..."}]}}</tool_call>';
}

export function isOfficeGenerateToolName(toolName: string): boolean {
  const clean = toolName.trim();
  return (
    clean === 'project_generate_document' ||
    clean === 'generate_document' ||
    clean === 'create_document'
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

    const extracted = await extractDocumentContent(bytes, relPath, {
      pages,
      sheet,
      maxChars,
      maxRowsPerSheet: maxRows,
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
