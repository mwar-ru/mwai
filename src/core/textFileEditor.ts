import JSZip from 'jszip';
import type { AttachmentItem } from '../types/mwai';
import type { AgentToolExecutionResult } from './agentLoop';
import { formatAttachmentSize } from './attachmentsSearch';
import { base64ToBytes, bytesToBase64 } from './officeDocuments';

const EDITABLE_OFFICE_EXT_RE = /\.(docx|xlsx|pptx|odt|ods|odp|csv|tsv)$/i;

const EDITABLE_TEXT_EXT_RE =
  /\.(txt|md|markdown|json|jsonc|json5|yaml|yml|xml|svg|html|htm|css|scss|sass|less|js|jsx|mjs|cjs|ts|tsx|mts|cts|py|pyw|rs|go|java|kt|kts|c|cc|cpp|cxx|h|hh|hpp|cs|rb|php|sh|bash|zsh|fish|ps1|psm1|bat|cmd|sql|ini|cfg|conf|toml|env|properties|log|srt|vtt|csv|tsv|tex|r|lua|swift|dart|scala|groovy|gradle|tf|hcl|graphql|gql|proto|prisma|vue|svelte|astro|gitignore|gitattributes|editorconfig|dockerignore|npmrc|eslintrc|prettierrc)$/i;

const EDITABLE_TEXT_BASENAMES = new Set([
  'dockerfile',
  'makefile',
  'cmakelists.txt',
  'procfile',
  'gemfile',
  'rakefile',
  'license',
  'readme',
  'changelog',
  '.env',
  '.gitignore',
  '.editorconfig',
]);

export function isEditableTextFileName(name: string, mimeType = ''): boolean {
  const clean = name.trim();
  if (!clean) return false;
  const base = (clean.split(/[/\\]/).pop() || clean).toLowerCase();
  if (EDITABLE_TEXT_EXT_RE.test(base) || EDITABLE_TEXT_BASENAMES.has(base)) {
    return true;
  }
  const mime = mimeType.toLowerCase();
  if (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/javascript' ||
    mime === 'application/typescript' ||
    mime === 'application/x-yaml' ||
    mime === 'application/sql'
  ) {
    return true;
  }
  return false;
}

export function isAttachmentEligibleForOriginalEdit(
  att: Pick<AttachmentItem, 'name' | 'kind' | 'mimeType'>,
): boolean {
  if (EDITABLE_OFFICE_EXT_RE.test(att.name)) return true;
  if (att.kind === 'code') return true;
  if (att.kind === 'document' && isEditableTextFileName(att.name, att.mimeType)) return true;
  return false;
}

export function inferTextMimeType(fileName: string): string {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.json') || lower.endsWith('.jsonc')) return 'application/json;charset=utf-8';
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'text/markdown;charset=utf-8';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html;charset=utf-8';
  if (lower.endsWith('.css')) return 'text/css;charset=utf-8';
  if (lower.endsWith('.xml') || lower.endsWith('.svg')) return 'application/xml;charset=utf-8';
  if (lower.endsWith('.csv')) return 'text/csv;charset=utf-8';
  if (lower.endsWith('.tsv')) return 'text/tab-separated-values;charset=utf-8';
  if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'text/yaml;charset=utf-8';
  return 'text/plain;charset=utf-8';
}

export function utf8ToBase64(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text));
}

export function base64ToUtf8(base64: string): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(base64ToBytes(base64));
}

export interface TextFileEditOperation {
  op:
    | 'replace'
    | 'replace_text'
    | 'replace_lines'
    | 'insert_before'
    | 'insert_after'
    | 'delete_lines'
    | 'append'
    | 'prepend'
    | 'set_content';
  find?: string;
  replace?: string;
  content?: string;
  text?: string;
  /** 1-based occurrence index (-1 = last). Applies when `all` is false. */
  occurrence?: number;
  all?: boolean;
  regex?: boolean;
  word_boundary?: boolean;
  /** 1-based line number for insert_before / insert_after. */
  line?: number;
  /** 1-based inclusive start line for replace_lines / delete_lines. */
  start_line?: number;
  /** 1-based inclusive end line for replace_lines / delete_lines. */
  end_line?: number;
}

export interface TextFileEditResult {
  content: string;
  appliedCount: number;
  operationSummaries: string[];
  warnings: string[];
  diffText: string;
  addedLines: number;
  removedLines: number;
}

function isUnicodeWordChar(ch: string | undefined): boolean {
  if (!ch) return false;
  return /[\p{L}\p{N}_]/u.test(ch);
}

function findStringOccurrences(
  haystack: string,
  needle: string,
  wordBoundary = false,
): Array<{ start: number; end: number }> {
  if (!needle) return [];
  const matches: Array<{ start: number; end: number }> = [];
  let pos = 0;
  while (pos <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, pos);
    if (idx < 0) break;
    const end = idx + needle.length;
    if (wordBoundary) {
      const before = idx > 0 ? haystack[idx - 1] : undefined;
      const after = end < haystack.length ? haystack[end] : undefined;
      if (isUnicodeWordChar(before) || isUnicodeWordChar(after)) {
        pos = idx + 1;
        continue;
      }
    }
    matches.push({ start: idx, end });
    pos = end;
  }
  return matches;
}

/**
 * Computes a concise, standard unified diff between two text snapshots.
 * Uses Myers/LCS dynamic programming for typical files and falls back to a
 * prefix/suffix hunk diff for very large files so runtime stays predictable.
 */
export function computeUnifiedLineDiff(
  beforeText: string,
  afterText: string,
  fileName = 'file',
  contextLines = 3,
): { diffText: string; addedLines: number; removedLines: number } {
  const normBefore = beforeText.replace(/\r\n/g, '\n');
  const normAfter = afterText.replace(/\r\n/g, '\n');
  if (normBefore === normAfter) {
    return { diffText: '', addedLines: 0, removedLines: 0 };
  }

  const a = normBefore === '' ? [] : normBefore.split('\n');
  const b = normAfter === '' ? [] : normAfter.split('\n');

  type DiffOp = { type: 'eq' | 'del' | 'add'; line: string; oldLine: number; newLine: number };
  const ops: DiffOp[] = [];

  // Trim identical prefix & suffix first so even large files with small edits stay fast
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  for (let i = 0; i < prefix; i += 1) {
    ops.push({ type: 'eq', line: a[i], oldLine: i + 1, newLine: i + 1 });
  }

  const midA = a.slice(prefix, a.length - suffix);
  const midB = b.slice(prefix, b.length - suffix);

  if (midA.length * midB.length <= 250_000) {
    const m = midA.length;
    const n = midB.length;
    const dp: Int32Array[] = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
    for (let i = m - 1; i >= 0; i -= 1) {
      for (let j = n - 1; j >= 0; j -= 1) {
        if (midA[i] === midB[j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        ops.push({
          type: 'eq',
          line: midA[i],
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
        });
        i += 1;
        j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        ops.push({ type: 'del', line: midA[i], oldLine: prefix + i + 1, newLine: prefix + j + 1 });
        i += 1;
      } else {
        ops.push({ type: 'add', line: midB[j], oldLine: prefix + i + 1, newLine: prefix + j + 1 });
        j += 1;
      }
    }
    while (i < m) {
      ops.push({ type: 'del', line: midA[i], oldLine: prefix + i + 1, newLine: prefix + j + 1 });
      i += 1;
    }
    while (j < n) {
      ops.push({ type: 'add', line: midB[j], oldLine: prefix + i + 1, newLine: prefix + j + 1 });
      j += 1;
    }
  } else {
    for (let i = 0; i < midA.length; i += 1) {
      ops.push({ type: 'del', line: midA[i], oldLine: prefix + i + 1, newLine: prefix + 1 });
    }
    for (let j = 0; j < midB.length; j += 1) {
      ops.push({
        type: 'add',
        line: midB[j],
        oldLine: prefix + midA.length + 1,
        newLine: prefix + j + 1,
      });
    }
  }

  for (let s = 0; s < suffix; s += 1) {
    const oldIdx = a.length - suffix + s;
    const newIdx = b.length - suffix + s;
    ops.push({ type: 'eq', line: a[oldIdx], oldLine: oldIdx + 1, newLine: newIdx + 1 });
  }

  let addedLines = 0;
  let removedLines = 0;
  const changedIndices: number[] = [];
  for (let idx = 0; idx < ops.length; idx += 1) {
    if (ops[idx].type === 'add') {
      addedLines += 1;
      changedIndices.push(idx);
    } else if (ops[idx].type === 'del') {
      removedLines += 1;
      changedIndices.push(idx);
    }
  }

  if (changedIndices.length === 0) {
    return { diffText: '', addedLines: 0, removedLines: 0 };
  }

  // Group into hunks with contextLines
  const hunks: Array<{ start: number; end: number }> = [];
  for (const idx of changedIndices) {
    const hStart = Math.max(0, idx - contextLines);
    const hEnd = Math.min(ops.length - 1, idx + contextLines);
    const prev = hunks[hunks.length - 1];
    if (prev && hStart <= prev.end + 1) {
      prev.end = Math.max(prev.end, hEnd);
    } else {
      hunks.push({ start: hStart, end: hEnd });
    }
  }

  const out: string[] = [`--- a/${fileName}`, `+++ b/${fileName}`];
  const MAX_DIFF_LINES = 240;
  let emitted = 0;
  let truncated = false;

  for (const hunk of hunks) {
    const slice = ops.slice(hunk.start, hunk.end + 1);
    const oldStart = slice[0]?.oldLine ?? 1;
    const newStart = slice[0]?.newLine ?? 1;
    const oldCount = slice.filter((x) => x.type !== 'add').length;
    const newCount = slice.filter((x) => x.type !== 'del').length;
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const item of slice) {
      if (emitted >= MAX_DIFF_LINES) {
        truncated = true;
        break;
      }
      const prefixChar = item.type === 'add' ? '+' : item.type === 'del' ? '-' : ' ';
      out.push(`${prefixChar}${item.line}`);
      emitted += 1;
    }
    if (truncated) break;
  }

  if (truncated) {
    out.push('… (diff сокращён для компактного отображения)');
  }

  return {
    diffText: out.join('\n'),
    addedLines,
    removedLines,
  };
}

export function editTextFileContent(
  sourceText: string,
  operations: TextFileEditOperation[],
  fileName = 'file.txt',
): TextFileEditResult {
  const usesCrlf = sourceText.includes('\r\n');
  let current = sourceText.replace(/\r\n/g, '\n');
  let appliedCount = 0;
  const operationSummaries: string[] = [];
  const warnings: string[] = [];

  for (const rawOp of operations) {
    if (!rawOp || typeof rawOp !== 'object') continue;
    const op = String(rawOp.op || '').trim().toLowerCase();

    if (op === 'set_content') {
      const next = String(rawOp.content ?? rawOp.text ?? '').replace(/\r\n/g, '\n');
      current = next;
      appliedCount += 1;
      operationSummaries.push(`полная замена содержимого (${next.split('\n').length} стр.)`);
      continue;
    }

    if (op === 'append') {
      const text = String(rawOp.content ?? rawOp.text ?? '').replace(/\r\n/g, '\n');
      if (!text) {
        warnings.push('append: передан пустой текст');
        continue;
      }
      current = current.length === 0 ? text : current.endsWith('\n') ? `${current}${text}` : `${current}\n${text}`;
      appliedCount += 1;
      operationSummaries.push(`добавлено в конец (${text.split('\n').length} стр.)`);
      continue;
    }

    if (op === 'prepend') {
      const text = String(rawOp.content ?? rawOp.text ?? '').replace(/\r\n/g, '\n');
      if (!text) {
        warnings.push('prepend: передан пустой текст');
        continue;
      }
      current = current.length === 0 ? text : text.endsWith('\n') ? `${text}${current}` : `${text}\n${current}`;
      appliedCount += 1;
      operationSummaries.push(`добавлено в начало (${text.split('\n').length} стр.)`);
      continue;
    }

    if (op === 'replace' || op === 'replace_text') {
      const find = String(rawOp.find ?? '').replace(/\r\n/g, '\n');
      const replace = String(rawOp.replace ?? rawOp.content ?? rawOp.text ?? '').replace(/\r\n/g, '\n');
      if (!find) {
        warnings.push(`${op}: не указан параметр "find"`);
        continue;
      }
      if (rawOp.regex) {
        try {
          const flags = rawOp.all !== false && typeof rawOp.occurrence !== 'number' ? 'gu' : 'u';
          const re = new RegExp(find, flags);
          if (!re.test(current)) {
            warnings.push(`${op}: регулярное выражение /${find}/ не найдено`);
            continue;
          }
          const next = current.replace(new RegExp(find, flags), replace);
          current = next;
          appliedCount += 1;
          operationSummaries.push(`замена по regex /${find.slice(0, 40)}/`);
        } catch (err) {
          warnings.push(`${op}: некорректное регулярное выражение: ${err instanceof Error ? err.message : String(err)}`);
        }
        continue;
      }

      const matches = findStringOccurrences(current, find, Boolean(rawOp.word_boundary));
      if (matches.length === 0) {
        warnings.push(`${op}: фрагмент «${find.slice(0, 60)}» не найден`);
        continue;
      }

      let selected = matches;
      if (typeof rawOp.occurrence === 'number' && Number.isFinite(rawOp.occurrence) && rawOp.occurrence !== 0) {
        const occ = Math.trunc(rawOp.occurrence);
        const idx = occ < 0 ? matches.length + occ : occ - 1;
        if (idx < 0 || idx >= matches.length) {
          warnings.push(`${op}: вхождение #${occ} вне диапазона 1..${matches.length}`);
          continue;
        }
        selected = [matches[idx]];
      } else if (rawOp.all === false) {
        selected = [matches[0]];
      }

      let rebuilt = '';
      let cursor = 0;
      for (const span of selected) {
        rebuilt += current.slice(cursor, span.start) + replace;
        cursor = span.end;
      }
      rebuilt += current.slice(cursor);
      current = rebuilt;
      appliedCount += selected.length;
      const occHint =
        matches.length > 1 && selected.length === matches.length
          ? ` (всего вхождений: ${matches.length})`
          : matches.length > 1
            ? ` (1 из ${matches.length})`
            : '';
      operationSummaries.push(`замена «${find.slice(0, 40)}» → «${replace.slice(0, 40)}»${occHint}`);
      continue;
    }

    if (op === 'replace_lines' || op === 'delete_lines') {
      const lines = current === '' ? [] : current.split('\n');
      const startLine = Math.max(1, Math.trunc(Number(rawOp.start_line ?? rawOp.line ?? 0)));
      const endLine = Math.max(
        startLine,
        Math.trunc(Number(rawOp.end_line ?? startLine)),
      );
      if (startLine > lines.length || lines.length === 0) {
        warnings.push(`${op}: строка ${startLine} вне диапазона (всего строк: ${lines.length})`);
        continue;
      }
      const clampedEnd = Math.min(lines.length, endLine);
      const count = clampedEnd - startLine + 1;
      if (op === 'delete_lines') {
        lines.splice(startLine - 1, count);
        current = lines.join('\n');
        appliedCount += 1;
        operationSummaries.push(`удалены строки ${startLine}–${clampedEnd}`);
      } else {
        const replacementText = String(rawOp.content ?? rawOp.text ?? rawOp.replace ?? '').replace(/\r\n/g, '\n');
        const replacementLines = replacementText === '' ? [] : replacementText.split('\n');
        lines.splice(startLine - 1, count, ...replacementLines);
        current = lines.join('\n');
        appliedCount += 1;
        operationSummaries.push(
          `заменены строки ${startLine}–${clampedEnd} (${replacementLines.length} нов. стр.)`,
        );
      }
      continue;
    }

    if (op === 'insert_before' || op === 'insert_after') {
      const insertText = String(rawOp.content ?? rawOp.text ?? '').replace(/\r\n/g, '\n');
      const lines = current === '' ? [] : current.split('\n');
      if (typeof rawOp.line === 'number' && Number.isFinite(rawOp.line) && rawOp.line >= 1) {
        const lineNum = Math.min(lines.length + 1, Math.max(1, Math.trunc(rawOp.line)));
        const insertLines = insertText.split('\n');
        const idx = op === 'insert_before' ? lineNum - 1 : Math.min(lines.length, lineNum);
        lines.splice(idx, 0, ...insertLines);
        current = lines.join('\n');
        appliedCount += 1;
        operationSummaries.push(
          `${op === 'insert_before' ? 'вставка до' : 'вставка после'} строки ${lineNum} (${insertLines.length} стр.)`,
        );
        continue;
      }
      const find = String(rawOp.find ?? '').replace(/\r\n/g, '\n');
      if (!find) {
        warnings.push(`${op}: укажите "line" или "find"`);
        continue;
      }
      const matches = findStringOccurrences(current, find, Boolean(rawOp.word_boundary));
      if (matches.length === 0) {
        warnings.push(`${op}: якорь «${find.slice(0, 60)}» не найден`);
        continue;
      }
      const occ =
        typeof rawOp.occurrence === 'number' && Number.isFinite(rawOp.occurrence) && rawOp.occurrence !== 0
          ? Math.trunc(rawOp.occurrence)
          : 1;
      const targetIdx = occ < 0 ? matches.length + occ : occ - 1;
      if (targetIdx < 0 || targetIdx >= matches.length) {
        warnings.push(`${op}: вхождение #${occ} вне диапазона 1..${matches.length}`);
        continue;
      }
      const span = matches[targetIdx];
      if (op === 'insert_before') {
        current = current.slice(0, span.start) + insertText + current.slice(span.start);
      } else {
        current = current.slice(0, span.end) + insertText + current.slice(span.end);
      }
      appliedCount += 1;
      operationSummaries.push(
        `${op === 'insert_before' ? 'вставка перед' : 'вставка после'} «${find.slice(0, 40)}»`,
      );
      continue;
    }

    warnings.push(`Неизвестная операция edit_file: «${op}»`);
  }

  const finalContent = usesCrlf ? current.replace(/\n/g, '\r\n') : current;
  const diff = computeUnifiedLineDiff(sourceText, finalContent, fileName);

  return {
    content: finalContent,
    appliedCount,
    operationSummaries,
    warnings,
    diffText: diff.diffText,
    addedLines: diff.addedLines,
    removedLines: diff.removedLines,
  };
}

export function findChatEditableTextAttachment(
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

  return (
    all.find(
      (a) =>
        (a.kind === 'code' || isEditableTextFileName(a.name, a.mimeType)) &&
        !EDITABLE_OFFICE_EXT_RE.test(a.name),
    ) ?? null
  );
}

export function isTextFileGenerateToolName(toolName: string): boolean {
  const clean = toolName.trim();
  return (
    clean === 'generate_text_file' ||
    clean === 'create_text_file' ||
    clean === 'create_file'
  );
}

export function isTextFileEditToolName(toolName: string): boolean {
  const clean = toolName.trim();
  return (
    clean === 'edit_file' ||
    clean === 'edit_text_file' ||
    clean === 'update_file'
  );
}

export function isZipPackageToolName(toolName: string): boolean {
  const clean = toolName.trim();
  return (
    clean === 'create_zip' ||
    clean === 'package_files' ||
    clean === 'archive_files'
  );
}

export interface TextFileToolOutcome {
  result: AgentToolExecutionResult;
  attachment?: AttachmentItem;
  writtenPath?: string;
}

export async function executeTextFileGenerateTool(params: {
  toolName: string;
  args: Record<string, unknown>;
  writeBinaryBase64?: (relativePath: string, base64: string) => Promise<void>;
}): Promise<TextFileToolOutcome> {
  const args = params.args ?? {};
  const rawName = String(args.file_name ?? args.fileName ?? args.path ?? '').trim();
  const content = typeof args.content === 'string'
    ? args.content
    : typeof args.text === 'string'
      ? args.text
      : typeof args.markdown === 'string'
        ? args.markdown
        : '';

  if (!rawName) {
    return {
      result: {
        status: 'error',
        tool_name: params.toolName,
        summary: 'Не указано имя файла',
        output: 'Укажите параметр "file_name" (например "script.py", "notes.md", "config.json").',
      },
    };
  }

  const baseName = rawName.split(/[/\\]/).pop() || rawName;
  const bytes = new TextEncoder().encode(content);
  const base64 = bytesToBase64(bytes);
  const mimeType = inferTextMimeType(baseName);
  const lineCount = content ? content.replace(/\r\n/g, '\n').split('\n').length : 0;

  let writtenPath: string | undefined;
  if (params.writeBinaryBase64) {
    const cleanRel = rawName.replace(/^[/\\]+/, '');
    await params.writeBinaryBase64(cleanRel, base64);
    writtenPath = cleanRel;
  }

  const attachment: AttachmentItem = {
    id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: baseName,
    sizeBytes: bytes.byteLength,
    kind: 'code',
    mimeType,
    dataBase64: base64,
    dataUrl: `data:${mimeType};base64,${base64}`,
    textContent: content.slice(0, 48_000),
    skipBinaryForLlm: true,
    previewText: `${lineCount} стр. · ${formatAttachmentSize(bytes.byteLength)}`,
  };

  return {
    result: {
      status: 'ok',
      tool_name: params.toolName,
      summary: `Создан файл ${writtenPath || baseName} (${lineCount} стр., ${formatAttachmentSize(bytes.byteLength)})`,
      output: writtenPath
        ? `Файл сохранён в проект: ${writtenPath} (${lineCount} стр., ${formatAttachmentSize(bytes.byteLength)}).`
        : `Файл «${baseName}» (${lineCount} стр., ${formatAttachmentSize(bytes.byteLength)}) прикреплён к сообщению.`,
    },
    attachment,
    writtenPath,
  };
}

export async function executeTextFileEditTool(params: {
  toolName: string;
  args: Record<string, unknown>;
  readSourceText: (
    sourceHint: string,
  ) => Promise<{
    text: string;
    fileName: string;
    mimeType?: string;
    sourceBase64?: string;
    sourceDiskPath?: string;
    allowOriginalEdit?: boolean;
  } | null>;
  writeBinaryBase64?: (relativePath: string, base64: string) => Promise<void>;
}): Promise<TextFileToolOutcome> {
  const args = params.args ?? {};
  const rawSource = String(args.path ?? args.file_name ?? args.fileName ?? args.file ?? '').trim();
  const rawOutput = String(
    args.output_path ?? args.outputPath ?? args.output_file_name ?? args.outputFileName ?? '',
  ).trim();
  const rawOperations = Array.isArray(args.operations)
    ? (args.operations as TextFileEditOperation[])
    : Array.isArray(args.edits)
      ? (args.edits as TextFileEditOperation[])
      : typeof args.content === 'string'
        ? [{ op: 'set_content' as const, content: args.content }]
        : [];

  if (rawOperations.length === 0) {
    return {
      result: {
        status: 'error',
        tool_name: params.toolName,
        summary: 'Не переданы операции редактирования',
        output:
          'Передайте массив "operations" (replace, replace_lines, insert_before, insert_after, delete_lines, append, prepend, set_content).',
      },
    };
  }

  const loaded = await params.readSourceText(rawSource);
  if (!loaded) {
    return {
      result: {
        status: 'error',
        tool_name: params.toolName,
        summary: `Исходный файл не найден${rawSource ? `: ${rawSource}` : ''}`,
        output: rawSource
          ? `Не удалось найти текстовый файл «${rawSource}» среди вложений или в проекте.`
          : 'В чате не найден прикреплённый текстовый/кодовый файл для редактирования.',
      },
    };
  }

  const outFileName = rawOutput
    ? rawOutput.split(/[/\\]/).pop() || loaded.fileName
    : loaded.fileName;

  const edited = editTextFileContent(loaded.text, rawOperations, outFileName);
  const bytes = new TextEncoder().encode(edited.content);
  const base64 = bytesToBase64(bytes);
  const mimeType = loaded.mimeType || inferTextMimeType(outFileName);
  const lineCount = edited.content ? edited.content.replace(/\r\n/g, '\n').split('\n').length : 0;

  let writtenPath: string | undefined;
  if (params.writeBinaryBase64) {
    const cleanRel = (rawOutput || rawSource || outFileName).replace(/^[/\\]+/, '');
    await params.writeBinaryBase64(cleanRel, base64);
    writtenPath = cleanRel;
  }

  const opsSummary =
    edited.operationSummaries.length > 0
      ? edited.operationSummaries.join('; ')
      : `правок: ${edited.appliedCount}`;
  const diffStats =
    edited.addedLines > 0 || edited.removedLines > 0
      ? ` (+${edited.addedLines}/-${edited.removedLines} стр.)`
      : '';

  const attachment: AttachmentItem = {
    id: `txt-edit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: outFileName,
    sizeBytes: bytes.byteLength,
    kind: 'code',
    mimeType,
    dataBase64: base64,
    dataUrl: `data:${mimeType};base64,${base64}`,
    textContent: edited.content.slice(0, 48_000),
    skipBinaryForLlm: true,
    previewText: `${lineCount} стр. · обновлено (${edited.appliedCount})${diffStats} · ${formatAttachmentSize(bytes.byteLength)}`,
    changeSummary: opsSummary,
    diffText: edited.diffText || undefined,
  };

  const warningsNote =
    edited.warnings.length > 0
      ? `\nПредупреждения:\n- ${edited.warnings.join('\n- ')}`
      : '';

  return {
    result: {
      status: 'ok',
      tool_name: params.toolName,
      summary: `Обновлён файл ${writtenPath || outFileName} (правок: ${edited.appliedCount}${diffStats})`,
      output: `${writtenPath ? `Файл обновлён в проекте: ${writtenPath}` : `Обновлённый файл «${outFileName}» прикреплён к сообщению`}\nИзменения: ${opsSummary}${diffStats}${warningsNote}`,
    },
    attachment,
    writtenPath,
  };
}

export interface ZipArchiveEntry {
  name: string;
  bytes: Uint8Array;
}

export async function createZipArchive(
  entries: ZipArchiveEntry[],
): Promise<{ bytes: Uint8Array; base64: string; sizeBytes: number; fileCount: number }> {
  const zip = new JSZip();
  const usedNames = new Set<string>();
  let fileCount = 0;

  for (const entry of entries) {
    const clean = entry.name
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .replace(/\.\.\//g, '')
      .trim();
    if (!clean) continue;
    let unique = clean;
    let counter = 2;
    while (usedNames.has(unique.toLowerCase())) {
      const dotIdx = clean.lastIndexOf('.');
      unique =
        dotIdx > 0
          ? `${clean.slice(0, dotIdx)}_${counter}${clean.slice(dotIdx)}`
          : `${clean}_${counter}`;
      counter += 1;
    }
    usedNames.add(unique.toLowerCase());
    zip.file(unique, entry.bytes);
    fileCount += 1;
  }

  const bytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  return {
    bytes,
    base64: bytesToBase64(bytes),
    sizeBytes: bytes.byteLength,
    fileCount,
  };
}

export async function executeZipPackageTool(params: {
  toolName: string;
  args: Record<string, unknown>;
  resolveFiles: (requestedNames: string[]) => Promise<ZipArchiveEntry[]>;
}): Promise<TextFileToolOutcome> {
  const args = params.args ?? {};
  const rawArchiveName = String(
    args.archive_name ?? args.file_name ?? args.fileName ?? args.name ?? 'files.zip',
  ).trim();
  const archiveName = rawArchiveName.toLowerCase().endsWith('.zip')
    ? rawArchiveName.split(/[/\\]/).pop() || 'files.zip'
    : `${rawArchiveName.split(/[/\\]/).pop() || 'files'}.zip`;

  const requestedFiles = Array.isArray(args.files)
    ? args.files.map((f) => String(f ?? '').trim()).filter(Boolean)
    : [];

  const entries = await params.resolveFiles(requestedFiles);
  if (entries.length === 0) {
    return {
      result: {
        status: 'error',
        tool_name: params.toolName,
        summary: 'Нет файлов для упаковки в ZIP',
        output:
          'Не найдено ни одного файла для архивации. Укажите массив имён в "files" или сначала создайте/прикрепите файлы.',
      },
    };
  }

  const archive = await createZipArchive(entries);
  const mimeType = 'application/zip';
  const attachment: AttachmentItem = {
    id: `zip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: archiveName,
    sizeBytes: archive.sizeBytes,
    kind: 'document',
    mimeType,
    dataBase64: archive.base64,
    dataUrl: `data:${mimeType};base64,${archive.base64}`,
    skipBinaryForLlm: true,
    previewText: `ZIP · ${archive.fileCount} файл(ов) · ${formatAttachmentSize(archive.sizeBytes)}`,
    changeSummary: `Упаковано файлов: ${entries.map((e) => e.name).join(', ')}`,
  };

  return {
    result: {
      status: 'ok',
      tool_name: params.toolName,
      summary: `Создан архив ${archiveName} (${archive.fileCount} файл., ${formatAttachmentSize(archive.sizeBytes)})`,
      output: `ZIP-архив «${archiveName}» создан (${archive.fileCount} файл., ${formatAttachmentSize(archive.sizeBytes)}): ${entries.map((e) => e.name).join(', ')}.`,
    },
    attachment,
  };
}
