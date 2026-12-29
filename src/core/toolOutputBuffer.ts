import type { AgentToolExecutionResult } from './agentLoop';

export const DEFAULT_INLINE_OUTPUT_LIMIT = 6500;
export const DEFAULT_MAX_BUFFER_ENTRIES = 40;
export const DEFAULT_MAX_BUFFER_CHARS = 24 * 1024 * 1024;
export const MAX_QUERY_OUTPUT_CHARS = 12000;

export type ToolOutputFormat = 'json' | 'ndjson' | 'markdown' | 'text';

export interface BufferedToolOutput {
  id: string;
  toolName: string;
  summary: string;
  rawOutput: string;
  charCount: number;
  lineCount: number;
  format: ToolOutputFormat;
  createdAt: number;
}

export type ExtractFilterOp =
  | 'eq'
  | 'neq'
  | 'contains'
  | 'not_contains'
  | 'starts_with'
  | 'ends_with'
  | 'regex'
  | 'in'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'exists'
  | 'empty';

export interface ExtractFilterRule {
  field: string;
  op?: ExtractFilterOp;
  value?: unknown;
  ignore_case?: boolean;
}

export interface ToolOutputQueryArgs {
  output_id?: string;
  mode?:
    | 'list'
    | 'schema'
    | 'slice'
    | 'extract'
    | 'grep'
    | 'regex_extract'
    | 'sections'
    | 'stats';
  root_path?: string;
  json_path?: string;
  where?: ExtractFilterRule[];
  fields?: string[];
  sort_by?: string;
  sort_dir?: 'asc' | 'desc';
  distinct_by?: string;
  group_by?: string;
  sum_field?: string;
  format?: 'table' | 'compact_json' | 'lines';
  max_field_chars?: number;
  offset?: number;
  limit?: number;
  start_line?: number;
  end_line?: number;
  pattern?: string;
  regex?: boolean;
  flags?: string;
  ignore_case?: boolean;
  invert?: boolean;
  context_lines?: number;
  group?: number | string;
  unique?: boolean;
  section_pattern?: string;
  match?: string;
  index?: number;
  field?: string;
}

interface ParsedJsonDetection {
  format: ToolOutputFormat;
  parsedJson?: unknown;
  ndjsonRecords?: unknown[];
}

function stripOuterJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const m = /^```(?:json|jsonc)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i.exec(trimmed);
  return m ? m[1].trim() : trimmed;
}

function tryDetectStructuredFormat(raw: string): ParsedJsonDetection {
  const trimmed = stripOuterJsonFence(raw);
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      const parsed = JSON.parse(trimmed);
      return { format: 'json', parsedJson: parsed };
    } catch {
      // fall through to ndjson / markdown / text
    }
  }

  // Check NDJSON (JSON Lines)
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length >= 2) {
    const sampleCount = Math.min(lines.length, 5);
    let allJson = true;
    for (let i = 0; i < sampleCount; i++) {
      const l = lines[i].trim();
      if (!(l.startsWith('{') && l.endsWith('}')) && !(l.startsWith('[') && l.endsWith(']'))) {
        allJson = false;
        break;
      }
      try {
        JSON.parse(l);
      } catch {
        allJson = false;
        break;
      }
    }
    if (allJson) {
      const records: unknown[] = [];
      for (const l of lines) {
        try {
          records.push(JSON.parse(l));
        } catch {
          // ignore malformed trailing line
        }
      }
      if (records.length >= 2) {
        return { format: 'ndjson', ndjsonRecords: records };
      }
    }
  }

  // Check Markdown headings
  const headingMatches = raw.match(/^#{1,6}\s+\S/gm);
  if (headingMatches && headingMatches.length >= 2) {
    return { format: 'markdown' };
  }

  return { format: 'text' };
}

function countLines(text: string): number {
  if (!text) return 0;
  let count = 1;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) count++;
  }
  return count;
}

export class ToolOutputBuffer {
  private entries: BufferedToolOutput[] = [];
  private seq = 0;
  private totalChars = 0;
  private readonly maxEntries: number;
  private readonly maxChars: number;

  constructor(opts?: { maxEntries?: number; maxChars?: number }) {
    this.maxEntries = opts?.maxEntries ?? DEFAULT_MAX_BUFFER_ENTRIES;
    this.maxChars = opts?.maxChars ?? DEFAULT_MAX_BUFFER_CHARS;
  }

  store(params: { toolName: string; summary: string; rawOutput: string }): BufferedToolOutput {
    const id = `out_${++this.seq}`;
    const rawOutput = params.rawOutput ?? '';
    const detected = tryDetectStructuredFormat(rawOutput);
    const entry: BufferedToolOutput = {
      id,
      toolName: params.toolName,
      summary: params.summary,
      rawOutput,
      charCount: rawOutput.length,
      lineCount: countLines(rawOutput),
      format: detected.format,
      createdAt: Date.now(),
    };
    this.entries.push(entry);
    this.totalChars += entry.charCount;

    while (
      this.entries.length > 1 &&
      (this.entries.length > this.maxEntries || this.totalChars > this.maxChars)
    ) {
      const removed = this.entries.shift();
      if (removed) {
        this.totalChars = Math.max(0, this.totalChars - removed.charCount);
      }
    }
    return entry;
  }

  get(id?: string): BufferedToolOutput | undefined {
    if (!id || !id.trim()) {
      return this.entries[this.entries.length - 1];
    }
    const clean = id.trim();
    return this.entries.find((e) => e.id === clean);
  }

  list(): BufferedToolOutput[] {
    return [...this.entries];
  }

  clear(): void {
    this.entries = [];
    this.totalChars = 0;
  }
}

/**
 * Strips optional `_mwai_extract` rule spec from tool/MCP args before invoking the external tool,
 * returning both the clean external arguments and the extraction query spec (if provided).
 */
export function splitMwaiExtractArg(rawArgs: Record<string, unknown> | undefined | null): {
  cleanArgs: Record<string, unknown>;
  extractSpec: ToolOutputQueryArgs | null;
} {
  if (!rawArgs || typeof rawArgs !== 'object') {
    return { cleanArgs: {}, extractSpec: null };
  }
  const hasKey = '_mwai_extract' in rawArgs || '_extract' in rawArgs;
  if (!hasKey) {
    return { cleanArgs: rawArgs, extractSpec: null };
  }
  const cleanArgs: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rawArgs)) {
    if (k === '_mwai_extract' || k === '_extract') continue;
    cleanArgs[k] = v;
  }
  const specRaw = rawArgs._mwai_extract ?? rawArgs._extract;
  if (specRaw && typeof specRaw === 'object' && !Array.isArray(specRaw)) {
    return { cleanArgs, extractSpec: specRaw as ToolOutputQueryArgs };
  }
  return { cleanArgs, extractSpec: null };
}

function getTypeLabel(val: unknown): string {
  if (val === null) return 'null';
  if (Array.isArray(val)) return `array[${val.length}]`;
  return typeof val;
}

function collectObjectFieldTypes(
  items: unknown[],
  maxSample = 25,
  maxNestedKeys = 24,
): string[] {
  const fieldTypes = new Map<string, Set<string>>();
  const limit = Math.min(items.length, maxSample);
  for (let i = 0; i < limit; i++) {
    const item = items[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
      if (!fieldTypes.has(k)) fieldTypes.set(k, new Set());
      fieldTypes.get(k)!.add(getTypeLabel(v));
      // Also surface 1 level of nested object keys (e.g. assignee.name)
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const subEntries = Object.entries(v as Record<string, unknown>).slice(0, 6);
        for (const [sk, sv] of subEntries) {
          const fullKey = `${k}.${sk}`;
          if (fieldTypes.size < maxNestedKeys + 20) {
            if (!fieldTypes.has(fullKey)) fieldTypes.set(fullKey, new Set());
            fieldTypes.get(fullKey)!.add(getTypeLabel(sv));
          }
        }
      }
    }
  }
  return Array.from(fieldTypes.entries())
    .slice(0, 32)
    .map(([k, types]) => `${k}: ${Array.from(types).join('|')}`);
}

interface PrimaryArrayInfo {
  path: string;
  items: unknown[];
}

function findPrimaryArray(parsed: unknown): PrimaryArrayInfo | null {
  if (Array.isArray(parsed)) {
    return { path: '.', items: parsed };
  }
  if (!parsed || typeof parsed !== 'object') return null;

  let best: PrimaryArrayInfo | null = null;
  const visit = (node: unknown, prefix: string, depth: number) => {
    if (depth > 3 || !node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      if (!best || node.length > best.items.length) {
        best = { path: prefix || '.', items: node };
      }
      return;
    }
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const nextPath = prefix ? `${prefix}.${k}` : k;
      if (Array.isArray(v)) {
        if (!best || v.length > best.items.length) {
          best = { path: nextPath, items: v };
        }
      } else if (v && typeof v === 'object' && depth < 3) {
        visit(v, nextPath, depth + 1);
      }
    }
  };
  visit(parsed, '', 0);
  return best;
}

export function resolveJsonPath(data: unknown, rawPath?: string): unknown {
  if (!rawPath || !rawPath.trim() || rawPath.trim() === '.' || rawPath.trim() === '$') {
    return data;
  }
  const normalized = rawPath.trim().replace(/^\$\.?/, '');
  const tokens: string[] = [];
  const re = /[^.[\]]+|\[(\d+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(normalized)) !== null) {
    tokens.push(m[1] !== undefined ? m[1] : m[0]);
  }
  let cur: unknown = data;
  for (const tok of tokens) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(tok);
      if (Number.isInteger(idx) && idx >= 0 && idx < cur.length) {
        cur = cur[idx];
      } else {
        // Pluck field across array elements if non-numeric token on array
        cur = cur
          .map((item) =>
            item && typeof item === 'object' ? (item as Record<string, unknown>)[tok] : undefined,
          )
          .filter((v) => v !== undefined);
      }
    } else if (typeof cur === 'object') {
      cur = (cur as Record<string, unknown>)[tok];
    } else {
      return undefined;
    }
  }
  return cur;
}

function buildJsonSchemaSummary(parsed: unknown): {
  lines: string[];
  primaryPath: string | null;
  sampleFields: string[];
} {
  const lines: string[] = [];
  let sampleFields: string[] = [];
  const primary = findPrimaryArray(parsed);

  if (Array.isArray(parsed)) {
    lines.push(`Структура JSON: корневой массив [${parsed.length} элементов]`);
    const fieldTypes = collectObjectFieldTypes(parsed);
    if (fieldTypes.length > 0) {
      lines.push(`Поля элементов: ${fieldTypes.join(', ')}`);
      sampleFields = fieldTypes.slice(0, 4).map((f) => f.split(':')[0].trim());
    }
  } else if (parsed && typeof parsed === 'object') {
    const entries = Object.entries(parsed as Record<string, unknown>);
    const topSummary = entries
      .slice(0, 20)
      .map(([k, v]) => `${k}: ${getTypeLabel(v)}`)
      .join(', ');
    lines.push(`Ключи верхнего уровня (${entries.length}): ${topSummary}`);
    if (primary && primary.path !== '.') {
      lines.push(`Основной массив: "${primary.path}" (${primary.items.length} элементов)`);
      const fieldTypes = collectObjectFieldTypes(primary.items);
      if (fieldTypes.length > 0) {
        lines.push(`Поля "${primary.path}[]": ${fieldTypes.join(', ')}`);
        sampleFields = fieldTypes.slice(0, 4).map((f) => f.split(':')[0].trim());
      }
    }
  } else {
    lines.push(`Структура JSON: ${getTypeLabel(parsed)}`);
  }
  return {
    lines,
    primaryPath: primary?.path ?? null,
    sampleFields,
  };
}

function extractMarkdownOutline(raw: string, maxHeadings = 20): string[] {
  const lines = raw.split(/\r?\n/);
  const headings: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(#{1,6})\s+(.+)$/.exec(lines[i].trim());
    if (m) {
      headings.push(`L${i + 1}: ${m[1]} ${m[2].trim().slice(0, 90)}`);
      if (headings.length >= maxHeadings) break;
    }
  }
  return headings;
}

export function formatBufferedToolOutputPreview(
  entry: BufferedToolOutput,
  inlineLimit = DEFAULT_INLINE_OUTPUT_LIMIT,
): string {
  const detected = tryDetectStructuredFormat(entry.rawOutput);
  const header = `[ПОЛНЫЙ ОТВЕТ СОХРАНЁН В БУФЕР: output_id="${entry.id}" · ${entry.charCount} символов · ${entry.lineCount} строк · формат: ${entry.format.toUpperCase()}]`;

  if (detected.format === 'json' && detected.parsedJson !== undefined) {
    const schema = buildJsonSchemaSummary(detected.parsedJson);
    const sampleChars = Math.min(2600, Math.max(1200, inlineLimit - 1600));
    const headSample = entry.rawOutput.slice(0, sampleChars);
    const rootHint = schema.primaryPath && schema.primaryPath !== '.' ? `"root_path": "${schema.primaryPath}", ` : '';
    const fieldsHint =
      schema.sampleFields.length > 0
        ? `"fields": ${JSON.stringify(schema.sampleFields)}, `
        : '';
    return [
      header,
      ...schema.lines,
      `Фрагмент начала (${headSample.length} из ${entry.charCount} символов):`,
      headSample,
      `… [скрыто ${entry.charCount - headSample.length} символов — ВСЕ данные доступны без потерь через tool_output_query]`,
      `Как оптимально обработать БЕЗ потери данных:`,
      `- Парсинг/фильтрация всего JSON локально (0 лишних токенов): tool_output_query {"output_id": "${entry.id}", "mode": "extract", ${rootHint}${fieldsHint}"where": [...], "limit": 50, "format": "table"}`,
      `- Поиск по всему ответу: tool_output_query {"output_id": "${entry.id}", "mode": "grep", "pattern": "..."}`,
      `- Прочитать полную схему или любой кусок: tool_output_query {"output_id": "${entry.id}", "mode": "schema"} или {"output_id": "${entry.id}", "mode": "slice", "offset": ${sampleChars}, "limit": 8000}`,
    ].join('\n');
  }

  if (detected.format === 'ndjson' && detected.ndjsonRecords) {
    const fieldTypes = collectObjectFieldTypes(detected.ndjsonRecords);
    const sampleFields = fieldTypes.slice(0, 4).map((f) => f.split(':')[0].trim());
    const headSample = entry.rawOutput.slice(0, 2400);
    return [
      header,
      `Структура NDJSON: ${detected.ndjsonRecords.length} JSON-записей`,
      ...(fieldTypes.length > 0 ? [`Поля записей: ${fieldTypes.join(', ')}`] : []),
      `Фрагмент начала (${headSample.length} из ${entry.charCount} символов):`,
      headSample,
      `… [скрыто ${entry.charCount - headSample.length} символов — ВСЕ записи доступны через tool_output_query]`,
      `Как обработать: tool_output_query {"output_id": "${entry.id}", "mode": "extract", "fields": ${JSON.stringify(sampleFields)}, "where": [...], "limit": 50, "format": "table"} или mode="grep"/"slice".`,
    ].join('\n');
  }

  // Markdown / plain text / logs / diff: keep HEAD + TAIL so errors/totals at the end are visible!
  const outline = detected.format === 'markdown' ? extractMarkdownOutline(entry.rawOutput) : [];
  const headChars = Math.min(2800, Math.floor(inlineLimit * 0.48));
  const tailChars = Math.min(1100, Math.floor(inlineLimit * 0.2));
  const head = entry.rawOutput.slice(0, headChars);
  const tail = entry.rawOutput.slice(-tailChars);
  const omitted = Math.max(0, entry.charCount - head.length - tail.length);

  return [
    header,
    ...(outline.length > 0 ? [`Разделы документа:\n${outline.join('\n')}`] : []),
    `--- НАЧАЛО (${head.length} символов) ---`,
    head,
    `… [пропущено ${omitted} символов в середине — весь текст без потерь сохранён в "${entry.id}"] …`,
    `--- КОНЕЦ (${tail.length} символов) ---`,
    tail,
    `Как прочитать нужное из "${entry.id}" без потерь:`,
    `- Поиск строк/ошибок: tool_output_query {"output_id": "${entry.id}", "mode": "grep", "pattern": "...", "context_lines": 2}`,
    `- Извлечь по regex / разделам: tool_output_query {"output_id": "${entry.id}", "mode": "${detected.format === 'markdown' ? 'sections' : 'regex_extract'}", ...}`,
    `- Читать подряд по строкам/смещению: tool_output_query {"output_id": "${entry.id}", "mode": "slice", "start_line": 1, "end_line": 200} (или offset/limit)`,
  ].join('\n');
}

function coerceComparable(val: unknown): number | string | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  const s = String(val).trim();
  if (s !== '' && !Number.isNaN(Number(s)) && /^-?\d+(?:\.\d+)?$/.test(s)) {
    return Number(s);
  }
  return s.toLowerCase();
}

function matchesFilterRule(record: unknown, rule: ExtractFilterRule): boolean {
  const actual = rule.field === '.' ? record : resolveJsonPath(record, rule.field);
  const op = rule.op ?? 'eq';
  const ignoreCase = rule.ignore_case !== false;

  if (op === 'exists') {
    const want = rule.value === undefined ? true : Boolean(rule.value);
    const exists = actual !== undefined && actual !== null;
    return want ? exists : !exists;
  }
  if (op === 'empty') {
    const isEmpty =
      actual === undefined ||
      actual === null ||
      actual === '' ||
      (Array.isArray(actual) && actual.length === 0) ||
      (typeof actual === 'object' && !Array.isArray(actual) && Object.keys(actual).length === 0);
    const want = rule.value === undefined ? true : Boolean(rule.value);
    return want ? isEmpty : !isEmpty;
  }

  const strActual =
    actual === undefined || actual === null
      ? ''
      : typeof actual === 'string'
        ? actual
        : JSON.stringify(actual);
  const normActual = ignoreCase ? strActual.toLowerCase() : strActual;

  const strTarget =
    rule.value === undefined || rule.value === null
      ? ''
      : typeof rule.value === 'string'
        ? rule.value
        : String(rule.value);
  const normTarget = ignoreCase ? strTarget.toLowerCase() : strTarget;

  switch (op) {
    case 'eq':
      if (actual === rule.value) return true;
      return normActual === normTarget;
    case 'neq':
      if (actual === rule.value) return false;
      return normActual !== normTarget;
    case 'contains':
      return normActual.includes(normTarget);
    case 'not_contains':
      return !normActual.includes(normTarget);
    case 'starts_with':
      return normActual.startsWith(normTarget);
    case 'ends_with':
      return normActual.endsWith(normTarget);
    case 'regex':
      try {
        const re = new RegExp(strTarget, ignoreCase ? 'i' : '');
        return re.test(strActual);
      } catch {
        return false;
      }
    case 'in': {
      const list = Array.isArray(rule.value)
        ? rule.value
        : typeof rule.value === 'string'
          ? rule.value.split(',').map((s) => s.trim())
          : [rule.value];
      return list.some((candidate) => {
        if (actual === candidate) return true;
        const cStr = candidate === null || candidate === undefined ? '' : String(candidate);
        return (ignoreCase ? cStr.toLowerCase() : cStr) === normActual;
      });
    }
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const a = coerceComparable(actual);
      const b = coerceComparable(rule.value);
      if (a === null || b === null) return false;
      if (op === 'gt') return a > b;
      if (op === 'gte') return a >= b;
      if (op === 'lt') return a < b;
      return a <= b;
    }
    default:
      return true;
  }
}

function formatCellValue(val: unknown, maxFieldChars: number): string {
  if (val === undefined || val === null) return '';
  let str: string;
  if (typeof val === 'string') {
    str = val;
  } else if (typeof val === 'number' || typeof val === 'boolean') {
    str = String(val);
  } else {
    str = JSON.stringify(val);
  }
  str = str.replace(/\r?\n/g, ' ↵ ').replace(/\s+/g, ' ').trim();
  if (str.length > maxFieldChars) {
    return `${str.slice(0, Math.max(12, maxFieldChars - 1))}…`;
  }
  return str;
}

function projectRecord(
  record: unknown,
  fields: string[] | undefined,
  maxFieldChars: number,
): Record<string, unknown> {
  if (!fields || fields.length === 0) {
    if (record && typeof record === 'object' && !Array.isArray(record)) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(record as Record<string, unknown>)) {
        if (typeof v === 'string' && v.length > maxFieldChars) {
          out[k] = `${v.slice(0, maxFieldChars)}…`;
        } else {
          out[k] = v;
        }
      }
      return out;
    }
    return { value: record };
  }
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    const raw = resolveJsonPath(record, field);
    if (typeof raw === 'string' && raw.length > maxFieldChars) {
      out[field] = `${raw.slice(0, maxFieldChars)}…`;
    } else {
      out[field] = raw;
    }
  }
  return out;
}

function clampQueryOutput(text: string, suffixHint?: string): string {
  if (text.length <= MAX_QUERY_OUTPUT_CHARS) return text;
  const trimmed = text.slice(0, MAX_QUERY_OUTPUT_CHARS);
  return `${trimmed}\n… [результат запроса сокращён до ${MAX_QUERY_OUTPUT_CHARS} символов${suffixHint ? `; ${suffixHint}` : ''}]`;
}

export function executeToolOutputQuery(
  buffer: ToolOutputBuffer,
  rawArgs: Record<string, unknown> | undefined | null,
): AgentToolExecutionResult {
  const args = (rawArgs ?? {}) as ToolOutputQueryArgs;
  const mode = args.mode || (args.pattern ? 'grep' : args.fields || args.where || args.root_path || args.json_path || args.group_by ? 'extract' : args.start_line || args.offset !== undefined ? 'slice' : 'schema');

  if (mode === 'list') {
    const items = buffer.list();
    if (items.length === 0) {
      return {
        status: 'ok',
        tool_name: 'tool_output_query',
        summary: 'Буфер длинных ответов пуст',
        output: 'В текущей сессии пока нет буферизованных длинных ответов инструментов.',
      };
    }
    const lines = items.map(
      (it) =>
        `- ${it.id} | ${it.toolName} | ${it.format.toUpperCase()} | ${it.charCount} символов, ${it.lineCount} строк | ${it.summary.slice(0, 90)}`,
    );
    return {
      status: 'ok',
      tool_name: 'tool_output_query',
      summary: `В буфере ответов: ${items.length}`,
      output: lines.join('\n'),
    };
  }

  const entry = buffer.get(args.output_id);
  if (!entry) {
    const available = buffer
      .list()
      .map((e) => `${e.id} (${e.toolName}, ${e.charCount} симв.)`)
      .join(', ');
    return {
      status: 'error',
      tool_name: 'tool_output_query',
      summary: `Буфер ${args.output_id || '(последний)'} не найден`,
      output: available
        ? `Запрошенный output_id не найден. Доступные буферы: ${available}`
        : 'Буфер длинных ответов пуст. Сначала вызовите инструмент или MCP, вернувший большой ответ.',
    };
  }

  // 1) SCHEMA / OUTLINE
  if (mode === 'schema') {
    const detected = tryDetectStructuredFormat(entry.rawOutput);
    if (detected.format === 'json' && detected.parsedJson !== undefined) {
      const target =
        args.root_path || args.json_path
          ? resolveJsonPath(detected.parsedJson, args.root_path || args.json_path)
          : detected.parsedJson;
      const schema = buildJsonSchemaSummary(target);
      const primary = findPrimaryArray(target);
      const sampleItem =
        primary && primary.items.length > 0
          ? JSON.stringify(primary.items[0], null, 2).slice(0, 1800)
          : JSON.stringify(target, null, 2).slice(0, 1800);
      return {
        status: 'ok',
        tool_name: 'tool_output_query',
        summary: `Схема JSON для ${entry.id} (${entry.charCount} симв.)`,
        output: [
          `output_id: ${entry.id} (${entry.toolName}) · ${entry.charCount} символов · ${entry.lineCount} строк`,
          ...schema.lines,
          `Пример 1-й записи:`,
          sampleItem,
        ].join('\n'),
      };
    }
    if (detected.format === 'ndjson' && detected.ndjsonRecords) {
      const fieldTypes = collectObjectFieldTypes(detected.ndjsonRecords);
      return {
        status: 'ok',
        tool_name: 'tool_output_query',
        summary: `Схема NDJSON для ${entry.id} (${detected.ndjsonRecords.length} записей)`,
        output: [
          `output_id: ${entry.id} (${entry.toolName}) · ${detected.ndjsonRecords.length} NDJSON-записей`,
          `Поля: ${fieldTypes.join(', ')}`,
          `Пример 1-й записи:\n${JSON.stringify(detected.ndjsonRecords[0], null, 2).slice(0, 1800)}`,
        ].join('\n'),
      };
    }
    const outline = extractMarkdownOutline(entry.rawOutput, 40);
    const firstLines = entry.rawOutput.split(/\r?\n/).slice(0, 15).join('\n');
    return {
      status: 'ok',
      tool_name: 'tool_output_query',
      summary: `Структура текста для ${entry.id} (${entry.lineCount} строк)`,
      output: [
        `output_id: ${entry.id} (${entry.toolName}) · формат: ${entry.format} · ${entry.charCount} символов · ${entry.lineCount} строк`,
        ...(outline.length > 0 ? [`Заголовки (${outline.length}):\n${outline.join('\n')}`] : []),
        `Первые строки:\n${firstLines.slice(0, 1800)}`,
      ].join('\n'),
    };
  }

  // 2) SLICE (exact lossless reading by lines or char offset)
  if (mode === 'slice') {
    if (args.start_line !== undefined || args.end_line !== undefined) {
      const lines = entry.rawOutput.split(/\r?\n/);
      const total = lines.length;
      const startLine = Math.max(1, Math.min(total || 1, Math.floor(Number(args.start_line) || 1)));
      const defaultSpan = 200;
      const endLine = Math.max(
        startLine,
        Math.min(
          total,
          Math.floor(Number(args.end_line) || startLine + defaultSpan - 1),
        ),
      );
      const slicedLines: string[] = [];
      let charSum = 0;
      let actualEnd = startLine - 1;
      for (let ln = startLine; ln <= endLine; ln++) {
        const formatted = `${ln}: ${lines[ln - 1] ?? ''}`;
        if (charSum + formatted.length > MAX_QUERY_OUTPUT_CHARS && slicedLines.length > 0) {
          break;
        }
        slicedLines.push(formatted);
        charSum += formatted.length + 1;
        actualEnd = ln;
      }
      const hasMore = actualEnd < total;
      const footer = hasMore
        ? `\n[Показаны строки ${startLine}–${actualEnd} из ${total}. Для продолжения: {"output_id": "${entry.id}", "mode": "slice", "start_line": ${actualEnd + 1}, "end_line": ${Math.min(total, actualEnd + defaultSpan)}}]`
        : `\n[Конец буфера ${entry.id}: строки ${startLine}–${actualEnd} из ${total}]`;
      return {
        status: 'ok',
        tool_name: 'tool_output_query',
        summary: `Чтение ${entry.id}: строки ${startLine}–${actualEnd} из ${total}`,
        output: slicedLines.join('\n') + footer,
      };
    }

    const offset = Math.max(0, Math.floor(Number(args.offset) || 0));
    const limit = Math.max(200, Math.min(MAX_QUERY_OUTPUT_CHARS, Math.floor(Number(args.limit) || 8000)));
    const chunk = entry.rawOutput.slice(offset, offset + limit);
    const nextOffset = offset + chunk.length;
    const remaining = Math.max(0, entry.charCount - nextOffset);
    const footer =
      remaining > 0
        ? `\n[Показано ${offset}–${nextOffset} из ${entry.charCount} символов (осталось ${remaining}). Далее: {"output_id": "${entry.id}", "mode": "slice", "offset": ${nextOffset}, "limit": ${limit}}]`
        : `\n[Конец буфера ${entry.id}: ${offset}–${nextOffset} из ${entry.charCount} символов]`;
    return {
      status: 'ok',
      tool_name: 'tool_output_query',
      summary: `Чтение ${entry.id}: символы ${offset}–${nextOffset} из ${entry.charCount}`,
      output: chunk + footer,
    };
  }

  // 3) GREP (exact or regex line search across full text)
  if (mode === 'grep') {
    const pattern = String(args.pattern ?? '').trim();
    if (!pattern) {
      return {
        status: 'error',
        tool_name: 'tool_output_query',
        summary: 'Не задан pattern для mode="grep"',
        output: 'Передайте "pattern" (подстроку или регулярное выражение) для поиска по буферу.',
      };
    }
    const ignoreCase = args.ignore_case !== false;
    const useRegex = args.regex !== false;
    const invert = Boolean(args.invert);
    const ctx = Math.max(0, Math.min(5, Math.floor(Number(args.context_lines) || 0)));
    const limit = Math.max(1, Math.min(200, Math.floor(Number(args.limit) || 60)));
    const offset = Math.max(0, Math.floor(Number(args.offset) || 0));

    let matcher: (line: string) => boolean;
    if (useRegex) {
      try {
        const re = new RegExp(pattern, ignoreCase ? 'i' : '');
        matcher = (line) => re.test(line);
      } catch (err) {
        return {
          status: 'error',
          tool_name: 'tool_output_query',
          summary: 'Некорректное регулярное выражение',
          output: `Ошибка regex "${pattern}": ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    } else {
      const needle = ignoreCase ? pattern.toLowerCase() : pattern;
      matcher = (line) => (ignoreCase ? line.toLowerCase() : line).includes(needle);
    }

    const lines = entry.rawOutput.split(/\r?\n/);
    const matchedIndices: number[] = [];
    for (let i = 0; i < lines.length; i++) {
      const ok = matcher(lines[i]);
      if (invert ? !ok : ok) {
        matchedIndices.push(i);
      }
    }
    if (matchedIndices.length === 0) {
      return {
        status: 'ok',
        tool_name: 'tool_output_query',
        summary: `Поиск "${pattern}" в ${entry.id}: совпадений 0`,
        output: `По шаблону "${pattern}" среди всех ${lines.length} строк буфера ${entry.id} совпадений не найдено.`,
      };
    }

    const page = matchedIndices.slice(offset, offset + limit);
    const outBlocks: string[] = [];
    let lastShownLine = -1;
    for (const idx of page) {
      const from = Math.max(0, idx - ctx);
      const to = Math.min(lines.length - 1, idx + ctx);
      if (lastShownLine >= 0 && from > lastShownLine + 1) {
        outBlocks.push('---');
      }
      for (let ln = Math.max(from, lastShownLine + 1); ln <= to; ln++) {
        const marker = ln === idx ? '>' : ' ';
        outBlocks.push(`${marker}${ln + 1}: ${lines[ln]}`);
      }
      lastShownLine = Math.max(lastShownLine, to);
    }
    const remaining = Math.max(0, matchedIndices.length - (offset + page.length));
    const body = clampQueryOutput(
      outBlocks.join('\n'),
      remaining > 0 ? `увеличьте offset до ${offset + page.length} или уточните pattern` : undefined,
    );
    return {
      status: 'ok',
      tool_name: 'tool_output_query',
      summary: `Поиск "${pattern}" в ${entry.id}: показано ${page.length} из ${matchedIndices.length} совпадений`,
      output:
        body +
        (remaining > 0
          ? `\n[Показаны совпадения ${offset + 1}–${offset + page.length} из ${matchedIndices.length}. Следующие: offset=${offset + page.length}]`
          : `\n[Всего совпадений по всему ответу: ${matchedIndices.length} из ${lines.length} строк]`),
    };
  }

  // 4) REGEX_EXTRACT (capture groups across entire output)
  if (mode === 'regex_extract') {
    const pattern = String(args.pattern ?? '').trim();
    if (!pattern) {
      return {
        status: 'error',
        tool_name: 'tool_output_query',
        summary: 'Не задан pattern для mode="regex_extract"',
        output: 'Передайте регулярное выражение в "pattern".',
      };
    }
    const rawFlags = typeof args.flags === 'string' ? args.flags : args.ignore_case === false ? 'g' : 'gi';
    const flags = rawFlags.includes('g') ? rawFlags : `${rawFlags}g`;
    let re: RegExp;
    try {
      re = new RegExp(pattern, flags);
    } catch (err) {
      return {
        status: 'error',
        tool_name: 'tool_output_query',
        summary: 'Некорректное регулярное выражение',
        output: `Ошибка regex "${pattern}": ${err instanceof Error ? err.message : String(err)}`,
      };
    }
    const unique = args.unique !== false;
    const limit = Math.max(1, Math.min(300, Math.floor(Number(args.limit) || 100)));
    const offset = Math.max(0, Math.floor(Number(args.offset) || 0));
    const extracted: string[] = [];
    const seen = new Set<string>();
    let m: RegExpExecArray | null;
    let safety = 0;
    while ((m = re.exec(entry.rawOutput)) !== null && safety < 25000) {
      safety++;
      if (m[0] === '') {
        re.lastIndex++;
        continue;
      }
      let val: string;
      if (typeof args.group === 'number') {
        val = m[args.group] ?? '';
      } else if (typeof args.group === 'string' && m.groups && args.group in m.groups) {
        val = m.groups[args.group] ?? '';
      } else if (m.groups && Object.keys(m.groups).length > 0) {
        val = JSON.stringify(m.groups);
      } else if (m.length > 1) {
        val = m.slice(1).filter((x) => x !== undefined).join(' | ');
      } else {
        val = m[0];
      }
      if (unique) {
        if (seen.has(val)) continue;
        seen.add(val);
      }
      extracted.push(val);
    }
    const page = extracted.slice(offset, offset + limit);
    return {
      status: 'ok',
      tool_name: 'tool_output_query',
      summary: `Regex-извлечение из ${entry.id}: ${page.length} из ${extracted.length}`,
      output: clampQueryOutput(
        page.length > 0
          ? page.map((v, i) => `${offset + i + 1}. ${v}`).join('\n') +
              (offset + page.length < extracted.length
                ? `\n[Всего извлечено ${extracted.length}; далее: offset=${offset + page.length}]`
                : `\n[Всего извлечено: ${extracted.length}]`)
          : `По regex "${pattern}" в ${entry.id} ничего не извлечено.`,
      ),
    };
  }

  // 5) SECTIONS (split markdown/logs by heading/separator pattern)
  if (mode === 'sections') {
    const rawSecPat = args.section_pattern?.trim() || '^#{1,6}\\s+';
    let secRe: RegExp;
    try {
      secRe = new RegExp(rawSecPat, args.ignore_case ? 'i' : '');
    } catch (err) {
      return {
        status: 'error',
        tool_name: 'tool_output_query',
        summary: 'Некорректный section_pattern',
        output: `Ошибка regex "${rawSecPat}": ${err instanceof Error ? err.message : String(err)}`,
      };
    }
    const lines = entry.rawOutput.split(/\r?\n/);
    const sections: Array<{ index: number; title: string; startLine: number; endLine: number; body: string }> = [];
    let curTitle = '(Введение)';
    let curStart = 1;
    let curLines: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (secRe.test(lines[i])) {
        if (curLines.length > 0) {
          sections.push({
            index: sections.length,
            title: curTitle,
            startLine: curStart,
            endLine: i,
            body: curLines.join('\n'),
          });
        }
        curTitle = lines[i].trim().slice(0, 120);
        curStart = i + 1;
        curLines = [lines[i]];
      } else {
        curLines.push(lines[i]);
      }
    }
    if (curLines.length > 0) {
      sections.push({
        index: sections.length,
        title: curTitle,
        startLine: curStart,
        endLine: lines.length,
        body: curLines.join('\n'),
      });
    }

    if (typeof args.index === 'number') {
      const target = sections[args.index];
      if (!target) {
        return {
          status: 'error',
          tool_name: 'tool_output_query',
          summary: `Раздел #${args.index} не найден`,
          output: `Доступно разделов: 0..${Math.max(0, sections.length - 1)}.`,
        };
      }
      return {
        status: 'ok',
        tool_name: 'tool_output_query',
        summary: `Раздел #${target.index} (${target.title.slice(0, 50)})`,
        output: clampQueryOutput(
          `[Раздел #${target.index} · строки ${target.startLine}–${target.endLine}]\n${target.body}`,
          `для чтения целиком используйте mode="slice", start_line=${target.startLine}`,
        ),
      };
    }

    if (args.match?.trim()) {
      const needle = args.match.trim().toLowerCase();
      const matched = sections.filter(
        (s) => s.title.toLowerCase().includes(needle) || s.body.toLowerCase().includes(needle),
      );
      if (matched.length === 0) {
        return {
          status: 'ok',
          tool_name: 'tool_output_query',
          summary: `Разделы по "${args.match}" не найдены`,
          output: `Среди ${sections.length} разделов в ${entry.id} совпадений по "${args.match}" нет.`,
        };
      }
      const limit = Math.max(1, Math.min(20, Math.floor(Number(args.limit) || 5)));
      const body = matched
        .slice(0, limit)
        .map((s) => `[Раздел #${s.index} · строки ${s.startLine}–${s.endLine}]\n${s.body}`)
        .join('\n\n---\n\n');
      return {
        status: 'ok',
        tool_name: 'tool_output_query',
        summary: `Найдено разделов по "${args.match}": ${matched.length}`,
        output: clampQueryOutput(body, `всего совпавших разделов: ${matched.length}`),
      };
    }

    const listText = sections
      .map(
        (s) =>
          `#${s.index} [L${s.startLine}–L${s.endLine}, ${s.body.length} симв.] ${s.title}`,
      )
      .join('\n');
    return {
      status: 'ok',
      tool_name: 'tool_output_query',
      summary: `Оглавление ${entry.id}: ${sections.length} разделов`,
      output: clampQueryOutput(
        listText + `\nЧтобы открыть раздел целиком: {"output_id": "${entry.id}", "mode": "sections", "index": 0}`,
      ),
    };
  }

  // 6) EXTRACT & STATS (deterministic JSON / NDJSON rule-based parsing over 100% of records)
  if (mode === 'extract' || mode === 'stats') {
    const detected = tryDetectStructuredFormat(entry.rawOutput);
    let dataset: unknown[] | null = null;
    let resolvedRaw: unknown = undefined;

    if (detected.format === 'json' && detected.parsedJson !== undefined) {
      const requestedPath = args.root_path || args.json_path;
      if (requestedPath) {
        resolvedRaw = resolveJsonPath(detected.parsedJson, requestedPath);
      } else {
        const primary = findPrimaryArray(detected.parsedJson);
        resolvedRaw = primary ? primary.items : detected.parsedJson;
      }
      if (Array.isArray(resolvedRaw)) {
        dataset = resolvedRaw;
      } else if (resolvedRaw !== undefined && resolvedRaw !== null) {
        dataset = [resolvedRaw];
      } else {
        dataset = [];
      }
    } else if (detected.format === 'ndjson' && detected.ndjsonRecords) {
      dataset = detected.ndjsonRecords;
    } else {
      if (mode === 'stats') {
        return {
          status: 'ok',
          tool_name: 'tool_output_query',
          summary: `Статистика ${entry.id}`,
          output: `output_id: ${entry.id}\nИнструмент: ${entry.toolName}\nФормат: ${entry.format}\nСимволов: ${entry.charCount}\nСтрок: ${entry.lineCount}`,
        };
      }
      return {
        status: 'error',
        tool_name: 'tool_output_query',
        summary: `Ответ ${entry.id} не является JSON/NDJSON`,
        output: `Буфер ${entry.id} имеет формат "${entry.format}". Для текста/логов используйте mode="grep", mode="regex_extract", mode="sections" или mode="slice".`,
      };
    }

    const totalBeforeFilter = dataset.length;
    const whereRules = Array.isArray(args.where) ? args.where : [];
    let filtered =
      whereRules.length > 0
        ? dataset.filter((item) => whereRules.every((r) => matchesFilterRule(item, r)))
        : [...dataset];

    if (args.distinct_by?.trim()) {
      const keyField = args.distinct_by.trim();
      const seen = new Set<string>();
      filtered = filtered.filter((item) => {
        const v = resolveJsonPath(item, keyField);
        const k = v === undefined || v === null ? '__null__' : typeof v === 'string' ? v : JSON.stringify(v);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }

    // Group / stats aggregation
    const groupField = args.group_by?.trim() || (mode === 'stats' ? args.field?.trim() : undefined);
    if (groupField) {
      const groups = new Map<string, { count: number; sum: number; sumCount: number }>();
      for (const item of filtered) {
        const rawKey = resolveJsonPath(item, groupField);
        const keyStr =
          rawKey === undefined || rawKey === null || rawKey === ''
            ? '(пусто)'
            : typeof rawKey === 'string'
              ? rawKey
              : JSON.stringify(rawKey);
        const g = groups.get(keyStr) ?? { count: 0, sum: 0, sumCount: 0 };
        g.count++;
        if (args.sum_field?.trim()) {
          const numVal = Number(resolveJsonPath(item, args.sum_field.trim()));
          if (Number.isFinite(numVal)) {
            g.sum += numVal;
            g.sumCount++;
          }
        }
        groups.set(keyStr, g);
      }
      const sortedGroups = Array.from(groups.entries()).sort((a, b) => b[1].count - a[1].count);
      const limit = Math.max(1, Math.min(200, Math.floor(Number(args.limit) || 60)));
      const lines = sortedGroups.slice(0, limit).map(([k, g]) =>
        args.sum_field?.trim()
          ? `- ${k}: ${g.count} шт. (сумма ${args.sum_field}: ${Number(g.sum.toFixed(4))})`
          : `- ${k}: ${g.count}`,
      );
      return {
        status: 'ok',
        tool_name: 'tool_output_query',
        summary: `Агрегация ${entry.id} по "${groupField}": ${sortedGroups.length} групп (из ${filtered.length} записей)`,
        output: clampQueryOutput(
          `Всего записей: ${totalBeforeFilter}, после фильтров: ${filtered.length}, уникальных групп по "${groupField}": ${sortedGroups.length}\n` +
            lines.join('\n'),
        ),
      };
    }

    if (mode === 'stats') {
      return {
        status: 'ok',
        tool_name: 'tool_output_query',
        summary: `Статистика ${entry.id}: ${filtered.length} из ${totalBeforeFilter} записей`,
        output: `output_id: ${entry.id}\nИнструмент: ${entry.toolName}\nФормат: ${entry.format}\nСимволов: ${entry.charCount}\nСтрок: ${entry.lineCount}\nВсего записей: ${totalBeforeFilter}\nПосле фильтров: ${filtered.length}`,
      };
    }

    if (args.sort_by?.trim()) {
      const sortField = args.sort_by.trim();
      const desc = args.sort_dir === 'desc';
      filtered.sort((a, b) => {
        const va = coerceComparable(resolveJsonPath(a, sortField));
        const vb = coerceComparable(resolveJsonPath(b, sortField));
        if (va === vb) return 0;
        if (va === null) return 1;
        if (vb === null) return -1;
        const cmp = va < vb ? -1 : 1;
        return desc ? -cmp : cmp;
      });
    }

    const offset = Math.max(0, Math.floor(Number(args.offset) || 0));
    const limit = Math.max(1, Math.min(300, Math.floor(Number(args.limit) || 50)));
    const maxFieldChars = Math.max(30, Math.min(4000, Math.floor(Number(args.max_field_chars) || 300)));
    const page = filtered.slice(offset, offset + limit);
    const fields =
      Array.isArray(args.fields) && args.fields.length > 0
        ? args.fields.map((f) => String(f).trim()).filter(Boolean)
        : undefined;
    const projected = page.map((item) => projectRecord(item, fields, maxFieldChars));
    const format = args.format || (fields && fields.length > 0 ? 'table' : 'compact_json');

    let body = '';
    if (projected.length === 0) {
      body = `Записей по заданным условиям не найдено (всего в источнике: ${totalBeforeFilter}).`;
    } else if (format === 'table') {
      const cols =
        fields ??
        Array.from(
          new Set(projected.flatMap((row) => Object.keys(row))),
        ).slice(0, 12);
      const headerRow = `| ${cols.join(' | ')} |`;
      const sepRow = `| ${cols.map(() => '---').join(' | ')} |`;
      const dataRows = projected.map(
        (row) => `| ${cols.map((c) => formatCellValue(row[c], maxFieldChars).replace(/\|/g, '\\|')).join(' | ')} |`,
      );
      body = [headerRow, sepRow, ...dataRows].join('\n');
    } else if (format === 'lines') {
      body = projected
        .map((row, idx) => {
          const pairs = Object.entries(row)
            .map(([k, v]) => `${k}=${formatCellValue(v, maxFieldChars)}`)
            .join(' · ');
          return `${offset + idx + 1}. ${pairs}`;
        })
        .join('\n');
    } else {
      body = JSON.stringify(projected, null, 2);
    }

    const remaining = Math.max(0, filtered.length - (offset + page.length));
    const footer =
      remaining > 0
        ? `\n[Показано ${offset + 1}–${offset + page.length} из ${filtered.length} (всего в буфере ${entry.id}: ${totalBeforeFilter}). Следующая страница: offset=${offset + page.length}, limit=${limit}]`
        : `\n[Показаны все ${filtered.length} подходящих записей из ${totalBeforeFilter} в буфере ${entry.id}]`;

    return {
      status: 'ok',
      tool_name: 'tool_output_query',
      summary: `Извлечено из ${entry.id}: ${page.length} из ${filtered.length} (всего ${totalBeforeFilter})`,
      output: clampQueryOutput(body, remaining > 0 ? `увеличьте offset до ${offset + page.length} или уменьшите limit/max_field_chars` : undefined) + footer,
    };
  }

  return {
    status: 'error',
    tool_name: 'tool_output_query',
    summary: `Неизвестный режим mode="${String(mode)}"`,
    output: 'Поддерживаемые режимы: list, schema, slice, extract, grep, regex_extract, sections, stats.',
  };
}

export function buildToolOutputQueryPromptLine(): string {
  return [
    `- tool_output_query: {"output_id": "out_1", "mode": "extract|schema|grep|regex_extract|sections|slice|stats|list", "root_path": "опц. путь к массиву JSON (напр. data.items)", "where": [{"field": "status", "op": "eq|neq|contains|regex|in|gt|lt|exists", "value": "..."}], "fields": ["id", "title"], "sort_by": "опц.", "sort_dir": "asc|desc", "group_by": "опц.", "pattern": "для grep/regex_extract", "start_line": 1, "end_line": 200, "offset": 0, "limit": 50, "format": "table|compact_json|lines"} — локальный детерминированный парсер и читалка ПОЛНЫХ буферизованных ответов инструментов/MCP без потери данных и лишних токенов`,
    `  Оптимизация больших ответов MCP/инструментов: если длинный ответ сохранён в буфер (output_id="out_N"), сначала посмотри его структуру из превью (или mode="schema"), а затем извлеки нужные поля/записи локально через mode="extract" / "grep" / "sections" (или дочитай целиком через mode="slice"). Если формат ответа MCP тебе уже заранее известен — можешь сразу передать в аргументы вызова MCP поле "_mwai_extract": {"mode": "extract", "root_path": "...", "where": [...], "fields": [...], "format": "table"} — mwai автоматически удалит "_mwai_extract" перед отправкой на MCP-сервер, сохранит сырой ответ в буфер и сразу вернёт готовую выжимку за 1 шаг.`,
  ].join('\n');
}
