export interface ExtractedToolCall {
  name: string;
  arguments: Record<string, unknown>;
  rawFormat: 'xml' | 'bbcode' | 'fence' | 'bullet' | 'json';
}

export interface ParsedAssistantPayload {
  thinking: string | null;
  visibleText: string;
  toolCalls: ExtractedToolCall[];
}

export type MarkdownBlock =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: string[]; ordered: boolean }
  | { type: 'code'; language: string; code: string; isDiff: boolean; filename?: string }
  | { type: 'table'; headers: string[]; rows: string[][] };

export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'link'; label: string; href: string };

/**
 * Recovers JSON payloads that contain trailing commentary, literal newlines inside strings,
 * or unescaped Windows backslashes (e.g. C:\Users\dev).
 */
export function recoverJsonObject(raw: string): Record<string, unknown> | null {
  const start = raw.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;

  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }

  const candidate = end !== -1 ? raw.slice(start, end + 1) : raw.slice(start) + '}'.repeat(Math.max(0, depth));

  const tryParse = (str: string): Record<string, unknown> | null => {
    try {
      const parsed = JSON.parse(str);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  };

  const direct = tryParse(candidate);
  if (direct) return direct;

  // Escape invalid backslashes (like \U, \d, \p) and literal linebreaks inside JSON strings
  const sanitized = candidate
    .replace(/\\(?!["\\/bfnrtu])/g, '\\\\')
    .replace(/\r?\n/g, '\\n');

  return tryParse(sanitized);
}

function coerceXmlParameterValue(rawValue: string): unknown {
  const trimmed = rawValue.trim();
  if (!trimmed) return '';
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (trimmed === 'null') return null;
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isFinite(num)) return num;
  }
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      const sanitized = trimmed
        .replace(/\\(?!["\\/bfnrtu])/g, '\\\\')
        .replace(/\r?\n/g, '\\n');
      try {
        return JSON.parse(sanitized);
      } catch {
        // fall through to raw string
      }
    }
  }
  // Strip only a single leading/trailing wrapper newline so code indentation inside
  // <parameter=old_text> / <parameter=new_text> / <parameter=content> stays exact.
  const unwrapped = rawValue.replace(/^\r?\n/, '').replace(/\r?\n$/, '');
  return unwrapped.includes('\n') ? unwrapped : unwrapped.trim();
}

const XML_NS_PREFIX_SOURCE = '(?:[a-z][a-z0-9_-]*:)?';
const XML_WRAPPER_NAMES_SOURCE = '(?:mcp_call|tool_call|api_call|function_calls|function_call)';
const XML_ENVELOPE_TOOL_NAMES = new Set([
  'tool_call',
  'mcp_call',
  'api_call',
  'function_call',
  'call_tool',
]);

function unwrapXmlToolEnvelope(
  rawName: string,
  rawArgs: Record<string, unknown>,
): { name: string; arguments: Record<string, unknown> } {
  const name = rawName.trim();
  if (
    XML_ENVELOPE_TOOL_NAMES.has(name.toLowerCase()) &&
    typeof rawArgs.name === 'string' &&
    VALID_BARE_TOOL_NAME_RE.test(rawArgs.name.trim())
  ) {
    const keys = Object.keys(rawArgs);
    if (keys.every((k) => ALLOWED_BARE_TOOL_KEYS.has(k))) {
      const innerRawArgs = 'arguments' in rawArgs ? rawArgs.arguments : rawArgs.args;
      const parsedInnerArgs = parseToolArgumentsField(innerRawArgs);
      if (parsedInnerArgs) {
        return { name: rawArgs.name.trim(), arguments: parsedInnerArgs };
      }
    }
  }
  return { name, arguments: rawArgs };
}

function parseXmlParameters(body: string): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  const paramRe = new RegExp(
    `<${XML_NS_PREFIX_SOURCE}parameter(?:\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^\\s>]+))|\\s+name\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^\\s>]+)))[^>]*>([\\s\\S]*?)<\\/${XML_NS_PREFIX_SOURCE}parameter>`,
    'gi',
  );
  let m: RegExpExecArray | null;
  while ((m = paramRe.exec(body)) !== null) {
    const key = (m[1] || m[2] || m[3] || m[4] || m[5] || m[6] || '').trim();
    if (!key) continue;
    args[key] = coerceXmlParameterValue(m[7] ?? '');
  }
  return args;
}

function extractXmlFunctionCalls(
  raw: string,
  allowUnclosedInsideWrapper = false,
): { calls: ExtractedToolCall[]; remaining: string } {
  const calls: ExtractedToolCall[] = [];
  // 1. Standard & namespaced paired <function=name>...</function> and <atem:invoke name="...">...</atem:invoke>
  const fnRe = new RegExp(
    `<(${XML_NS_PREFIX_SOURCE}(?:function|invoke))(?:\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^\\s/>]+))|\\s+name\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^\\s/>]+)))[^>]*?(?:\\/>|>([\\s\\S]*?)<\\/\\1>)`,
    'gi',
  );
  let remaining = raw.replace(fnRe, (_m, _tag, a1, a2, a3, b1, b2, b3, body?: string) => {
    const rawName = String(a1 || a2 || a3 || b1 || b2 || b3 || '').trim();
    if (!rawName) return '';
    const unwrapped = unwrapXmlToolEnvelope(rawName, body ? parseXmlParameters(body) : {});
    calls.push({
      name: unwrapped.name,
      arguments: unwrapped.arguments,
      rawFormat: 'xml',
    });
    return '';
  });

  // 2. Inside an already-closed <tool_call> / <atem:function_calls>, tolerate omitted </function> / </invoke>
  if (allowUnclosedInsideWrapper && calls.length === 0) {
    const unclosedFnRe = new RegExp(
      `<${XML_NS_PREFIX_SOURCE}(?:function|invoke)(?:\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^\\s/>]+))|\\s+name\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^\\s/>]+)))[^>]*>([\\s\\S]*)$`,
      'i',
    );
    const m = unclosedFnRe.exec(remaining);
    if (m) {
      const rawName = String(m[1] || m[2] || m[3] || m[4] || m[5] || m[6] || '').trim();
      if (rawName) {
        const unwrapped = unwrapXmlToolEnvelope(rawName, parseXmlParameters(m[7] ?? ''));
        calls.push({
          name: unwrapped.name,
          arguments: unwrapped.arguments,
          rawFormat: 'xml',
        });
        remaining = remaining.slice(0, m.index);
      }
    }
  }

  return { calls, remaining };
}

function maskNonToolCodeSpans(text: string): {
  masked: string;
  restore: (value: string) => string;
} {
  const protectedTokens: string[] = [];
  const mask = (s: string) => {
    const idx = protectedTokens.push(s) - 1;
    return `\uE000MWAI_CODE_${idx}\uE001`;
  };
  let masked = text.replace(/```(?!(?:tool_call|mcp_call)\b)[\s\S]*?```/gi, mask);
  masked = masked.replace(/`[^`\n]+`/g, (match) => {
    // Avoid letting an unmatched backtick inside one JSON string swallow `}{` across adjacent calls
    if (/\}\s*\{/.test(match)) return match;
    return mask(match);
  });
  return {
    masked,
    restore: (value: string) =>
      value.replace(/\uE000MWAI_CODE_(\d+)\uE001/g, (_m, i) => protectedTokens[Number(i)] ?? ''),
  };
}

/**
 * Removes tool-call markup (`<tool_call>`, `<mcp_call>`, `<api_call>`, `<function=...>`,
 * `<invoke name="...">`, `[mcp_call]`, `[tool_call]`, ```` ```tool_call ```` / ```` ```mcp_call ````,
 * standalone bullet calls, bare JSON tool calls, and unclosed trailing tags) while preserving normal prose
 * and backticked code mentions.
 */
export function stripToolCallMarkup(raw: string): string {
  if (!raw) return '';
  let text = raw;

  // Strip tool_call / mcp_call fenced blocks first (complete and unclosed trailing)
  text = text.replace(/```(?:tool_call|mcp_call)\b[\s\S]*?```/gi, '');
  text = text.replace(/```(?:tool_call|mcp_call)\b[\s\S]*$/i, '');

  // Temporarily mask remaining fenced code blocks and inline code spans
  const { masked, restore } = maskNonToolCodeSpans(text);
  text = masked;

  // Strip complete XML/BBCode tool blocks (including namespaced <atem:function_calls> and self-closing <function=.../>)
  text = text.replace(
    new RegExp(`<(${XML_NS_PREFIX_SOURCE}${XML_WRAPPER_NAMES_SOURCE})\\b[^>]*>[\\s\\S]*?<\\/\\1>`, 'gi'),
    '',
  );
  text = text.replace(
    new RegExp(
      `<(${XML_NS_PREFIX_SOURCE}(?:function|invoke))(?:\\s*=\\s*(?:"[^"]+"|'[^']+'|[^\\s/>]+)|\\s+name\\s*=\\s*(?:"[^"]+"|'[^']+'|[^\\s/>]+))[^>]*?(?:\\/>|>[\\s\\S]*?<\\/\\1>)`,
      'gi',
    ),
    '',
  );
  // Strip orphaned <parameter ...>...</parameter> / <atem:parameter ...>...</atem:parameter> blocks when opening <invoke>/<function> was dropped
  text = text.replace(
    new RegExp(
      `<(${XML_NS_PREFIX_SOURCE}parameter)(?:\\s*=\\s*(?:"[^"]+"|'[^']+'|[^\\s/>]+)|\\s+name\\s*=\\s*(?:"[^"]+"|'[^']+'|[^\\s/>]+))[^>]*>[\\s\\S]*?<\\/\\1>`,
      'gi',
    ),
    '',
  );
  text = text.replace(/\[(?:mcp_call|tool_call)\][\s\S]*?\[\/(?:mcp_call|tool_call)\]/gi, '');

  // Strip unclosed trailing tool blocks (truncated streams/history, e.g. ...<parameter=limit>\n3\n</par)
  text = text.replace(
    new RegExp(`<${XML_NS_PREFIX_SOURCE}${XML_WRAPPER_NAMES_SOURCE}\\b[^>]*>[\\s\\S]*$`, 'i'),
    '',
  );
  text = text.replace(
    new RegExp(
      `<${XML_NS_PREFIX_SOURCE}(?:function|invoke|parameter)(?:\\s*=\\s*(?:"[^"]+"|'[^']+'|[^\\s/>]+)|\\s+name\\s*=\\s*(?:"[^"]+"|'[^']+'|[^\\s/>]+))[^>]*>[\\s\\S]*$`,
      'i',
    ),
    '',
  );
  text = text.replace(/\[(?:mcp_call|tool_call)\][\s\S]*$/i, '');

  // Strip partial incomplete opening/closing tool tags right at the tail during streaming
  text = text.replace(
    new RegExp(`<\\/?${XML_NS_PREFIX_SOURCE}(?:tool_call|mcp_call|api_call|function_calls|function_call)\\b[^\\n<>]*$`, 'i'),
    '',
  );
  text = text.replace(
    new RegExp(`<${XML_NS_PREFIX_SOURCE}(?:function|invoke|parameter)(?:\\s*=|\\s+name\\s*=)[^\\n<>]*$`, 'i'),
    '',
  );
  text = text.replace(
    new RegExp(`<\\/?${XML_NS_PREFIX_SOURCE}(?:function_ca|invok|paramet)[^\\n<>]*$`, 'i'),
    '',
  );

  // Strip stray closing tags & empty <details> wrappers
  text = text.replace(
    new RegExp(`<\\/${XML_NS_PREFIX_SOURCE}(?:mcp_call|tool_call|api_call|function_calls|function_call|function|invoke|parameter)>`, 'gi'),
    '',
  );
  text = text.replace(/<details>\s*(?:<summary>[\s\S]*?<\/summary>)?\s*<\/details>/gi, '');

  // Strip standalone ► / ▶ / ▸ bullet tool-call blocks (complete or truncated mid-JSON)
  text = stripBulletToolCalls(text).cleaned;

  // Strip bare JSON tool-call objects emitted without <tool_call> tags (complete or truncated tail)
  text = extractBareJsonToolCalls(text, restore, { stripStreamingPrefix: true }).remaining;

  // Restore masked code spans/blocks
  text = restore(text);

  return text.replace(/\n{3,}/g, '\n\n').trim();
}

const BULLET_TOOL_HEADER_RE =
  /(^|\n)([ \t]*(?:►|▶|▸)[ \t]*([a-z][a-z0-9_]*_[a-z0-9_]+|mcp__[a-zA-Z0-9_.-]+|mcp::[a-zA-Z0-9_.-]+::[a-zA-Z0-9_.:-]+)[ \t]*(?:\r?\n[ \t]*|[ \t]+))(?=\{)/g;

function scanBalancedJsonSpan(text: string, braceStart: number): { endIdx: number; truncated: boolean } {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = braceStart; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return { endIdx: i, truncated: false };
      }
    }
  }
  return { endIdx: -1, truncated: depth > 0 };
}

export function extractBulletToolCalls(
  maskedText: string,
  restore: (val: string) => string,
): { calls: ExtractedToolCall[]; remaining: string; hasTruncated: boolean } {
  const calls: ExtractedToolCall[] = [];
  let hasTruncated = false;
  let out = '';
  let cursor = 0;

  BULLET_TOOL_HEADER_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = BULLET_TOOL_HEADER_RE.exec(maskedText)) !== null) {
    const matchStart = m.index;
    const prefixNewline = m[1];
    const lineStart = matchStart + prefixNewline.length;
    if (lineStart < cursor) continue;

    const toolName = m[3].trim();
    const braceStart = matchStart + m[0].length;
    const span = scanBalancedJsonSpan(maskedText, braceStart);

    if (span.endIdx !== -1) {
      const jsonRaw = restore(maskedText.slice(braceStart, span.endIdx + 1));
      const parsedArgs = recoverJsonObject(jsonRaw);
      if (parsedArgs) {
        calls.push({
          name: toolName,
          arguments: parsedArgs,
          rawFormat: 'bullet',
        });
        out += maskedText.slice(cursor, lineStart);
        cursor = span.endIdx + 1;
        BULLET_TOOL_HEADER_RE.lastIndex = cursor;
        continue;
      }
    } else if (span.truncated) {
      hasTruncated = true;
      out += maskedText.slice(cursor, lineStart);
      cursor = maskedText.length;
      break;
    }
  }

  out += maskedText.slice(cursor);
  return { calls, remaining: out, hasTruncated };
}

function stripBulletToolCalls(maskedText: string): { cleaned: string; hasTruncated: boolean } {
  const res = extractBulletToolCalls(maskedText, (v) => v);
  return { cleaned: res.remaining, hasTruncated: res.hasTruncated };
}

/**
 * Finds the end index of a `<think>` block starting at `contentStart`, ignoring `</think>`
 * mentions inside fenced code blocks or short matched inline backtick spans (e.g. when a model
 * quotes the tag while reasoning about formatting).
 */
function findRealThinkClose(raw: string, contentStart: number): { closeStart: number; closeEnd: number } | null {
  let i = contentStart;
  let inFence = false;
  let inInlineCode = false;
  let inlineCodeStart = -1;

  const matchesTag = (idx: number, tag: string) =>
    raw.slice(idx, idx + tag.length).toLowerCase() === tag;

  while (i < raw.length) {
    // Handle fenced code blocks ```...```
    if (raw.startsWith('```', i) && !inInlineCode) {
      inFence = !inFence;
      i += 3;
      continue;
    }
    if (inFence) {
      i += 1;
      continue;
    }

    // Handle inline backtick spans (bounded so a stray unmatched backtick can't hide the real close)
    if (raw[i] === '`') {
      if (!inInlineCode) {
        const nextTick = raw.indexOf('`', i + 1);
        if (nextTick !== -1 && nextTick - i <= 260) {
          inInlineCode = true;
          inlineCodeStart = i;
        }
      } else {
        inInlineCode = false;
        inlineCodeStart = -1;
      }
      i += 1;
      continue;
    }
    if (inInlineCode) {
      if (i - inlineCodeStart > 260) {
        inInlineCode = false;
        inlineCodeStart = -1;
      } else {
        i += 1;
        continue;
      }
    }

    if (matchesTag(i, '</think>')) {
      return { closeStart: i, closeEnd: i + 8 };
    }
    i += 1;
  }
  return null;
}

/**
 * Extracts `<think>...</think>` blocks safely without splitting prematurely on quoted `</think>`
 * tags inside backticks or code fences.
 */
export function extractThinkBlocks(raw: string): { thinkingParts: string[]; remaining: string } {
  const thinkingParts: string[] = [];
  let remaining = '';
  let cursor = 0;

  while (cursor < raw.length) {
    const lowerRest = raw.slice(cursor).toLowerCase();
    const relOpen = lowerRest.indexOf('<think>');
    if (relOpen === -1) {
      remaining += raw.slice(cursor);
      break;
    }
    const openStart = cursor + relOpen;
    const contentStart = openStart + 7;
    remaining += raw.slice(cursor, openStart);

    const close = findRealThinkClose(raw, contentStart);
    if (close) {
      const inner = raw.slice(contentStart, close.closeStart).trim();
      if (inner) thinkingParts.push(inner);
      cursor = close.closeEnd;
    } else {
      // Unclosed trailing <think>
      const inner = raw.slice(contentStart).trim();
      if (inner) thinkingParts.push(inner);
      cursor = raw.length;
    }
  }

  return { thinkingParts, remaining };
}

export function stripThinkBlocks(raw: string): string {
  return extractThinkBlocks(raw).remaining;
}

const KNOWN_MWAI_TOOL_NAME_RE =
  /^(?:(?:plan|project|git|github|memory|watch|reference)_[a-z0-9_]+|mcp_rule_(?:upsert|delete)|tool_output_query|web_search|read_document|generate_document|edit_document|generate_text_file|create_text_file|create_file|edit_file|edit_text_file|update_file|create_zip|package_files|archive_files|mcp__[a-zA-Z0-9_.-]+|mcp::[a-zA-Z0-9_.-]+::[a-zA-Z0-9_.:-]+)$/i;
const VALID_BARE_TOOL_NAME_RE =
  /^(?:mcp::[a-zA-Z0-9_.-]+::[a-zA-Z0-9_.:-]+|[a-z][a-z0-9_.-]{1,120})$/i;
const ALLOWED_BARE_TOOL_KEYS = new Set(['name', 'args', 'arguments', 'id', 'type']);

function parseToolArgumentsField(rawArgs: unknown): Record<string, unknown> | null {
  if (rawArgs === undefined || rawArgs === null) return {};
  if (typeof rawArgs === 'object' && !Array.isArray(rawArgs)) {
    return rawArgs as Record<string, unknown>;
  }
  if (typeof rawArgs === 'string') {
    const trimmed = rawArgs.trim();
    if (!trimmed) return {};
    if (trimmed.startsWith('{')) {
      return recoverJsonObject(trimmed);
    }
  }
  return null;
}

const ALLOWED_IMPLICIT_PLAN_CREATE_KEYS = new Set([
  'title',
  'goal',
  'description',
  'steps',
  'replace',
  'mode',
]);
const ALLOWED_IMPLICIT_PLAN_STEP_KEYS = new Set([
  'id',
  'title',
  'substeps',
  'status',
  'note',
  'notes',
  'description',
]);
const ALLOWED_IMPLICIT_PLAN_QUESTIONS_KEYS = new Set(['title', 'intro', 'questions']);
const ALLOWED_IMPLICIT_PLAN_UPDATE_KEYS = new Set([
  'step_id',
  'title',
  'status',
  'note',
  'substep_id',
  'substep_status',
  'substeps',
]);
const ALLOWED_IMPLICIT_PLAN_SPLIT_KEYS = new Set(['step_id', 'substeps', 'note']);
const VALID_PLAN_STEP_STATUSES = new Set([
  'pending',
  'in_progress',
  'done',
  'skipped',
  'blocked',
  'manual_review',
]);

/**
 * Recovers unambiguous bare payload-only plan tool calls emitted without a `{name, args}` wrapper
 * (for example when a local model emits `{"title": "...", "goal": "...", "steps": [...]}` directly
 * after prose instead of `<tool_call>{"name":"plan_create","args":{...}}</tool_call>`).
 * Non-plan JSON objects are never matched.
 */
function inferImplicitBarePlanToolCall(
  parsed: Record<string, unknown>,
): { name: string; arguments: Record<string, unknown> } | null {
  const keys = Object.keys(parsed);
  if (keys.length === 0) return null;

  // 1. Bare plan_create payload: { title, goal?, description?, steps: [...] }
  if (
    Array.isArray(parsed.steps) &&
    parsed.steps.length > 0 &&
    keys.every((k) => ALLOWED_IMPLICIT_PLAN_CREATE_KEYS.has(k))
  ) {
    const hasTitle = typeof parsed.title === 'string' && parsed.title.trim().length > 0;
    const hasGoal = typeof parsed.goal === 'string' && parsed.goal.trim().length > 0;
    if (!hasTitle && !hasGoal) return null;

    let hasObjectStep = false;
    const allStepsValid = parsed.steps.every((step) => {
      if (typeof step === 'string') return step.trim().length > 0;
      if (!step || typeof step !== 'object' || Array.isArray(step)) return false;
      const obj = step as Record<string, unknown>;
      if (typeof obj.title !== 'string' || !obj.title.trim()) return false;
      const stepKeys = Object.keys(obj);
      if (stepKeys.some((k) => !ALLOWED_IMPLICIT_PLAN_STEP_KEYS.has(k))) return false;
      hasObjectStep = true;
      return true;
    });

    if (allStepsValid && (hasGoal || hasObjectStep)) {
      return { name: 'plan_create', arguments: parsed };
    }
  }

  // 2. Bare plan_ask_questions payload: { title?, intro?, questions: [{ question, options?, ... }] }
  if (
    Array.isArray(parsed.questions) &&
    parsed.questions.length > 0 &&
    keys.every((k) => ALLOWED_IMPLICIT_PLAN_QUESTIONS_KEYS.has(k))
  ) {
    const allQuestionsValid = parsed.questions.every((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
      const obj = item as Record<string, unknown>;
      return typeof obj.question === 'string' && obj.question.trim().length > 0;
    });
    if (allQuestionsValid) {
      return { name: 'plan_ask_questions', arguments: parsed };
    }
  }

  // 3. Bare plan_update_step payload: { step_id: "step-1", status: "done", ... }
  if (
    typeof parsed.step_id === 'string' &&
    /^step-\d+/i.test(parsed.step_id.trim()) &&
    keys.every((k) => ALLOWED_IMPLICIT_PLAN_UPDATE_KEYS.has(k))
  ) {
    const statusOk =
      typeof parsed.status === 'string' && VALID_PLAN_STEP_STATUSES.has(parsed.status.trim());
    const subStatusOk =
      typeof parsed.substep_status === 'string' &&
      VALID_PLAN_STEP_STATUSES.has(parsed.substep_status.trim());
    if (statusOk || subStatusOk) {
      return { name: 'plan_update_step', arguments: parsed };
    }
  }

  // 4. Bare plan_split_step payload: { step_id: "step-1", substeps: [...] }
  if (
    typeof parsed.step_id === 'string' &&
    /^step-\d+/i.test(parsed.step_id.trim()) &&
    Array.isArray(parsed.substeps) &&
    parsed.substeps.length > 0 &&
    keys.every((k) => ALLOWED_IMPLICIT_PLAN_SPLIT_KEYS.has(k))
  ) {
    return { name: 'plan_split_step', arguments: parsed };
  }

  return null;
}

function parseBareToolCallObject(
  parsed: Record<string, unknown> | null,
): { name: string; arguments: Record<string, unknown> } | null {
  if (!parsed) return null;
  if (typeof parsed.name !== 'string') {
    return inferImplicitBarePlanToolCall(parsed);
  }
  const name = parsed.name.trim();
  if (!VALID_BARE_TOOL_NAME_RE.test(name)) return null;

  const keys = Object.keys(parsed);
  if (keys.some((k) => !ALLOWED_BARE_TOOL_KEYS.has(k))) return null;

  const hasArgsKey = 'args' in parsed || 'arguments' in parsed;
  if (!hasArgsKey) {
    return KNOWN_MWAI_TOOL_NAME_RE.test(name) ? { name, arguments: {} } : null;
  }
  const rawArgs = 'arguments' in parsed ? parsed.arguments : parsed.args;
  const args = parseToolArgumentsField(rawArgs);
  if (!args) return null;
  return { name, arguments: args };
}

function looksLikeTruncatedBareToolTail(
  tail: string,
  stripStreamingPrefix: boolean,
): boolean {
  const nameMatch = /^\{\s*"name"\s*:\s*"([^"\n]*)/i.exec(tail);
  if (nameMatch) {
    const partialName = nameMatch[1].trim();
    const afterNameQuote = tail.slice(nameMatch[0].length);
    const nameClosed = afterNameQuote.startsWith('"');
    if (!nameClosed) {
      return /^(?:plan_|project_|git_|github_|memory_|watch_|reference_|mcp_rule_|tool_output_query|web_search|read_document|generate_document|edit_document|generate_text_file|create_text_file|create_file|edit_file|edit_text_file|update_file|create_zip|package_files|archive_files|mcp__|mcp::)/i.test(partialName);
    }
    if (!VALID_BARE_TOOL_NAME_RE.test(partialName)) return false;
    if (
      /^\s*,\s*"(?:args|arguments)"\s*:/i.test(afterNameQuote.slice(1)) ||
      KNOWN_MWAI_TOOL_NAME_RE.test(partialName)
    ) {
      return true;
    }
    return false;
  }
  if (stripStreamingPrefix && /^\{\s*"name"\s*:\s*"?$/i.test(tail)) {
    return true;
  }
  if (/^\{\s*"(?:args|arguments)"\s*:[\s\S]*"name"\s*:\s*"/i.test(tail)) {
    return true;
  }
  // Truncated streaming bare plan_create / plan_ask_questions / plan_update_step tails
  if (
    /^\{\s*"title"\s*:\s*"[^"\n]*"\s*,\s*"(?:goal|steps|questions)"\s*:/i.test(tail) ||
    /^\{\s*"goal"\s*:\s*"[^"\n]*"\s*,\s*"(?:title|steps)"\s*:/i.test(tail) ||
    /^\{\s*"steps"\s*:\s*\[\s*\{\s*"title"\s*:/i.test(tail) ||
    /^\{\s*"questions"\s*:\s*\[\s*\{\s*"question"\s*:/i.test(tail) ||
    /^\{\s*"step_id"\s*:\s*"step-\d+[^"\n]*"\s*,\s*"(?:status|substeps|substep_id)"\s*:/i.test(tail)
  ) {
    return true;
  }
  return false;
}

/**
 * Extracts bare JSON tool calls (`{"name": "project_read_file", "args": {...}}` or `"arguments": ...`,
 * as well as unambiguous bare `plan_create` / `plan_ask_questions` / `plan_update_step` / `plan_split_step`
 * payloads) emitted without `<tool_call>` wrapper tags (including back-to-back concatenated `}{` calls and
 * truncated trailing bare tool calls). Non-tool JSON objects and prose code blocks are left untouched.
 */
export function extractBareJsonToolCalls(
  maskedText: string,
  restore: (val: string) => string,
  options?: { stripStreamingPrefix?: boolean },
): { calls: ExtractedToolCall[]; remaining: string; hasTruncated: boolean } {
  const calls: ExtractedToolCall[] = [];
  let hasTruncated = false;
  let out = '';
  let cursor = 0;

  const candidateRe =
    /\{\s*"(?:name|args|arguments|id|type|title|goal|description|steps|questions|intro|step_id)"\s*:/gi;
  let m: RegExpExecArray | null;

  while ((m = candidateRe.exec(maskedText)) !== null) {
    const braceStart = m.index;
    if (braceStart < cursor) continue;

    const span = scanBalancedJsonSpan(maskedText, braceStart);
    if (span.endIdx !== -1) {
      const jsonRaw = restore(maskedText.slice(braceStart, span.endIdx + 1));
      const parsed = recoverJsonObject(jsonRaw);
      const validCall = parseBareToolCallObject(parsed);
      if (validCall) {
        calls.push({
          name: validCall.name,
          arguments: validCall.arguments,
          rawFormat: 'json',
        });
        out += maskedText.slice(cursor, braceStart);
        cursor = span.endIdx + 1;
        candidateRe.lastIndex = cursor;
        continue;
      }
      // Valid JSON object, but not a bare tool call -> keep scanning inside/after it
      continue;
    }

    if (span.truncated) {
      const tail = restore(maskedText.slice(braceStart));
      if (looksLikeTruncatedBareToolTail(tail, Boolean(options?.stripStreamingPrefix))) {
        hasTruncated = true;
        out += maskedText.slice(cursor, braceStart);
        cursor = maskedText.length;
        break;
      }
    }
  }

  out += maskedText.slice(cursor);
  return { calls, remaining: out, hasTruncated };
}

/**
 * Recovers complete, balanced JSON tool calls (`{"name": "...", "args": {...}}` or unambiguous
 * bare plan payloads) emitted after an opening `<tool_call>` / `<mcp_call>` / `<api_call>` tag
 * whose closing tag was omitted (for example when a local model stops early with `finish_reason=stop`).
 */
export function extractUnclosedTagJsonToolCalls(
  maskedText: string,
  restore: (val: string) => string,
): { calls: ExtractedToolCall[]; remaining: string } {
  const calls: ExtractedToolCall[] = [];
  const openTagRe = /<(?:mcp_call|tool_call|api_call)\b[^>]*>/gi;
  let out = '';
  let cursor = 0;
  let m: RegExpExecArray | null;

  while ((m = openTagRe.exec(maskedText)) !== null) {
    if (m.index < cursor) continue;
    const tagStart = m.index;
    const afterTag = tagStart + m[0].length;
    let braceStart = afterTag;
    while (braceStart < maskedText.length && /\s/.test(maskedText[braceStart])) {
      braceStart += 1;
    }
    if (maskedText[braceStart] !== '{') {
      continue;
    }
    const span = scanBalancedJsonSpan(maskedText, braceStart);
    if (span.endIdx === -1) {
      continue;
    }
    const jsonRaw = restore(maskedText.slice(braceStart, span.endIdx + 1));
    const parsed = recoverJsonObject(jsonRaw);
    if (!parsed) {
      continue;
    }
    if (typeof parsed.name === 'string' && parsed.name.trim()) {
      const rawArgs = parsed.arguments ?? parsed.args;
      const args = parseToolArgumentsField(rawArgs) ?? {};
      calls.push({
        name: parsed.name.trim(),
        arguments: args,
        rawFormat: 'xml',
      });
    } else {
      const implicit = inferImplicitBarePlanToolCall(parsed);
      if (!implicit) continue;
      calls.push({
        name: implicit.name,
        arguments: implicit.arguments,
        rawFormat: 'xml',
      });
    }
    out += maskedText.slice(cursor, tagStart);
    cursor = span.endIdx + 1;
    openTagRe.lastIndex = cursor;
  }

  out += maskedText.slice(cursor);
  return { calls, remaining: out };
}

/**
 * Extracts `<think>...</think>` blocks, XML/BBCode/fenced tool calls
 * (including `<tool_call><function=...><parameter=...>...</parameter></function></tool_call>`,
 * self-closing `<function=.../>`, `<invoke name="...">`, complete JSON inside unclosed
 * `<tool_call>` wrappers, and bare JSON tool calls emitted without wrapper tags), and cleans
 * raw tool markup and empty `<details>` / `<summary>` shells while preserving fenced code blocks
 * and inline backtick mentions in prose.
 */
export function parseAssistantPayload(raw: string): ParsedAssistantPayload {
  const toolCalls: ExtractedToolCall[] = [];
  const { thinkingParts, remaining: afterThink } = extractThinkBlocks(raw);
  let text = afterThink;

  // Mask non-tool code fences & inline code spans so prose examples of <tool_call> are never executed or stripped
  const { masked, restore } = maskNonToolCodeSpans(text);
  text = masked;

  const extractCall = (
    body: string,
    rawFormat: ExtractedToolCall['rawFormat'],
    allowUnclosedInner = false,
  ): string => {
    const restoredBody = restore(body);
    const xmlRes = extractXmlFunctionCalls(restoredBody, allowUnclosedInner);
    if (xmlRes.calls.length > 0) {
      toolCalls.push(...xmlRes.calls);
      return '';
    }
    const parsed = recoverJsonObject(restoredBody);
    if (parsed && typeof parsed.name === 'string') {
      const rawArgs = parsed.arguments ?? parsed.args;
      const args = parseToolArgumentsField(rawArgs) ?? {};
      toolCalls.push({ name: parsed.name.trim(), arguments: args, rawFormat });
      return '';
    }
    if (parsed) {
      const implicit = inferImplicitBarePlanToolCall(parsed);
      if (implicit) {
        toolCalls.push({ name: implicit.name, arguments: implicit.arguments, rawFormat });
        return '';
      }
    }
    return '';
  };

  text = text.replace(
    new RegExp(`<(${XML_NS_PREFIX_SOURCE}${XML_WRAPPER_NAMES_SOURCE})\\b[^>]*>([\\s\\S]*?)<\\/\\1>`, 'gi'),
    (_m, _tag: string, inner: string) => extractCall(inner, 'xml', true),
  );
  text = text.replace(/\[(?:mcp_call|tool_call)\]([\s\S]*?)\[\/(?:mcp_call|tool_call)\]/gi, (_m, inner: string) =>
    extractCall(inner, 'bbcode', true),
  );
  text = text.replace(/```(?:mcp_call|tool_call)\b\s*([\s\S]*?)```/gi, (_m, inner: string) =>
    extractCall(inner, 'fence', true),
  );

  // Extract standalone <function=...> / <function name="..."> / <invoke name="..."> blocks
  const standaloneXml = extractXmlFunctionCalls(text, false);
  if (standaloneXml.calls.length > 0) {
    toolCalls.push(...standaloneXml.calls);
    text = standaloneXml.remaining;
  }

  // Fallback: recover complete balanced JSON tool calls after unclosed <tool_call> tags
  const unclosedJson = extractUnclosedTagJsonToolCalls(text, restore);
  if (unclosedJson.calls.length > 0) {
    toolCalls.push(...unclosedJson.calls);
    text = unclosedJson.remaining;
  }

  // Fallback: extract ► / ▶ / ▸ tool_name { ...json... } blocks emitted after context drift/compaction
  const bulletRes = extractBulletToolCalls(text, restore);
  if (bulletRes.calls.length > 0) {
    toolCalls.push(...bulletRes.calls);
    text = bulletRes.remaining;
  }

  // Fallback: extract bare JSON tool calls emitted without <tool_call> tags (e.g. concatenated {"name":...,"args":...})
  const bareJsonRes = extractBareJsonToolCalls(text, restore);
  if (bareJsonRes.calls.length > 0) {
    toolCalls.push(...bareJsonRes.calls);
    text = bareJsonRes.remaining;
  }

  return {
    thinking: thinkingParts.length > 0 ? thinkingParts.join('\n\n') : null,
    visibleText: stripToolCallMarkup(restore(text)),
    toolCalls,
  };
}

/**
 * Builds the verbatim raw representation of an assistant message for Ctrl+Click raw copy,
 * preserving unstripped `<think>`, raw `<tool_call>` / `<function=...>` tags, and tool traces.
 */
export function buildRawAssistantMessageText(msg: {
  content: string;
  rawContent?: string;
  thinking?: string;
  model?: string;
  providerId?: string;
  createdAt?: string;
  stepNumber?: number;
  stepIssueLabel?: string;
  sourceDevice?: string;
  interrupted?: boolean;
  tokensUsed?: number;
  tokPerSec?: number;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    reasoningTokens?: number;
    cachedInputTokens?: number;
    totalTokens?: number;
    prefillMs?: number;
    prefillTokPerSec?: number;
    generationMs?: number;
    tokPerSec?: number;
    totalDurationMs?: number;
    finishReason?: string;
  };
  toolCalls?: Array<{ toolName: string; argsText?: string; argsPreview?: string }>;
}): string {
  const metaLines: string[] = [];
  if (msg.model || msg.providerId) {
    const modelPart = msg.model ? msg.model : 'не указана';
    const provPart = msg.providerId ? ` (провайдер: ${msg.providerId})` : '';
    metaLines.push(`Модель: ${modelPart}${provPart}`);
  }

  const runBadges: string[] = [];
  if (msg.stepNumber !== undefined) runBadges.push(`шаг ${msg.stepNumber}`);
  if (msg.createdAt) {
    const ms = Date.parse(msg.createdAt);
    const label = !/^\d{1,2}:\d{2}(:\d{2})?$/.test(msg.createdAt.trim()) && !Number.isNaN(ms)
      ? new Date(ms).toLocaleString('ru-RU')
      : msg.createdAt;
    runBadges.push(`время ${label}`);
  }
  if (msg.sourceDevice) runBadges.push(`устройство: ${msg.sourceDevice}`);
  if (msg.usage?.finishReason) runBadges.push(`finish_reason=${msg.usage.finishReason}`);
  if (msg.stepIssueLabel) runBadges.push(msg.stepIssueLabel);
  if (msg.interrupted) runBadges.push('прервано');
  if (runBadges.length > 0) {
    metaLines.push(`Выполнение: ${runBadges.join(' · ')}`);
  }

  const tokParts: string[] = [];
  if (typeof msg.usage?.inputTokens === 'number') tokParts.push(`prompt=${msg.usage.inputTokens}`);
  if (typeof msg.usage?.outputTokens === 'number') tokParts.push(`output=${msg.usage.outputTokens}`);
  if (typeof msg.usage?.reasoningTokens === 'number') {
    tokParts.push(`reasoning=${msg.usage.reasoningTokens}`);
  }
  if (typeof msg.usage?.cachedInputTokens === 'number') {
    tokParts.push(`cached=${msg.usage.cachedInputTokens}`);
  }
  if (typeof msg.usage?.totalTokens === 'number') {
    tokParts.push(`total=${msg.usage.totalTokens}`);
  } else if (typeof msg.tokensUsed === 'number' && msg.tokensUsed > 0) {
    tokParts.push(`total=${msg.tokensUsed}`);
  }
  if (tokParts.length > 0) {
    metaLines.push(`Токены: ${tokParts.join(', ')}`);
  }

  const timingParts: string[] = [];
  if (typeof msg.usage?.totalDurationMs === 'number') {
    timingParts.push(`total=${msg.usage.totalDurationMs} мс`);
  }
  if (typeof msg.usage?.prefillMs === 'number') {
    timingParts.push(`prefill=${msg.usage.prefillMs} мс`);
  }
  if (typeof msg.usage?.prefillTokPerSec === 'number') {
    timingParts.push(`prefill_speed=${msg.usage.prefillTokPerSec.toFixed(1)} tok/s`);
  }
  if (typeof msg.usage?.generationMs === 'number') {
    timingParts.push(`gen=${msg.usage.generationMs} мс`);
  }
  const effTps = msg.usage?.tokPerSec ?? msg.tokPerSec;
  if (typeof effTps === 'number' && effTps > 0) {
    timingParts.push(`speed=${effTps.toFixed(1)} tok/s`);
  }
  if (timingParts.length > 0) {
    metaLines.push(`Тайминги: ${timingParts.join(', ')}`);
  }

  const parts: string[] = [];
  if (metaLines.length > 0) {
    parts.push(`[mwai raw]\n${metaLines.join('\n')}\n---`);
  }

  const rawBody = typeof msg.rawContent === 'string' && msg.rawContent.length > 0 ? msg.rawContent : msg.content;
  const hasInlineThink = /<think>/i.test(rawBody);
  if (msg.thinking && msg.thinking.trim() && !hasInlineThink) {
    parts.push(`<think>\n${msg.thinking.trim()}\n</think>`);
  }
  if (rawBody) {
    parts.push(rawBody);
  }
  if (
    (!msg.rawContent || msg.rawContent.length === 0) &&
    Array.isArray(msg.toolCalls) &&
    msg.toolCalls.length > 0 &&
    !/(?:<tool_call|<function=|<invoke\s)/i.test(rawBody)
  ) {
    const traces = msg.toolCalls.map((tc) => {
      const rawArgs = tc.argsText || tc.argsPreview || '{}';
      return `<tool_call>{"name": ${JSON.stringify(tc.toolName)}, "args": ${rawArgs}}</tool_call>`;
    });
    parts.push(traces.join('\n'));
  }
  return parts.join('\n\n');
}

export function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function tokenizeInline(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\[([^[\]]+)\]\(([^)\s]+(?:\([^)]*\)[^)\s]*)*)\)|(https?:\/\/[^\s<>()]+(?:\([^\s<>()]*\)[^\s<>()]*)*))/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    const full = match[0];
    if (full.startsWith('`') && full.endsWith('`')) {
      tokens.push({ type: 'code', value: full.slice(1, -1) });
    } else if (full.startsWith('**') && full.endsWith('**')) {
      tokens.push({ type: 'bold', value: full.slice(2, -2) });
    } else if (match[2] && match[3]) {
      const href = match[3];
      if (isSafeHttpUrl(href)) {
        tokens.push({ type: 'link', label: match[2], href });
      } else {
        tokens.push({ type: 'text', value: match[2] });
      }
    } else if (match[4]) {
      const href = match[4].replace(/[.,;:!?]+$/, '');
      const trailing = match[4].slice(href.length);
      if (isSafeHttpUrl(href)) {
        tokens.push({ type: 'link', label: href, href });
      } else {
        tokens.push({ type: 'text', value: href });
      }
      if (trailing) tokens.push({ type: 'text', value: trailing });
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return tokens;
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(trimmed);
}

/**
 * Pure React-safe Markdown + GFM Table + Code/Diff block parser (zero raw HTML injection).
 */
export function parseMarkdownBlocks(input: string): MarkdownBlock[] {
  const lines = input.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    const fenceMatch = line.match(/^```([^\s]*)(?:\s+(.+))?$/);
    if (fenceMatch) {
      const language = (fenceMatch[1] || 'text').toLowerCase();
      const filename = fenceMatch[2]?.trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      const code = codeLines.join('\n');
      const isDiff =
        language === 'diff' ||
        codeLines.some((l) => l.startsWith('@@ ')) ||
        (codeLines.some((l) => l.startsWith('+')) && codeLines.some((l) => l.startsWith('-')));
      blocks.push({ type: 'code', language, code, isDiff, filename });
      continue;
    }

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        text: headingMatch[2].trim(),
      });
      i++;
      continue;
    }

    // GFM Table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Unordered or ordered list
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, '').trim());
        i++;
      }
      blocks.push({ type: 'list', items, ordered });
      continue;
    }

    // Paragraph
    const paraLines: string[] = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].startsWith('```') &&
      !/^#{1,4}\s+/.test(lines[i]) &&
      !/^\s*([-*]|\d+\.)\s+/.test(lines[i]) &&
      !(lines[i].includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    blocks.push({ type: 'paragraph', text: paraLines.join('\n') });
  }

  return blocks;
}
