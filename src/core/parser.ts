export interface ExtractedToolCall {
  name: string;
  arguments: Record<string, unknown>;
  rawFormat: 'xml' | 'bbcode' | 'fence';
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

/**
 * Extracts `<think>...</think>` blocks, XML/BBCode/fenced tool calls,
 * and cleans empty `<details>` / `<summary>` shells.
 */
export function parseAssistantPayload(raw: string): ParsedAssistantPayload {
  const thinkingParts: string[] = [];
  const toolCalls: ExtractedToolCall[] = [];
  let text = raw;

  text = text.replace(/<think>([\s\S]*?)<\/think>/gi, (_match, inner: string) => {
    const trimmed = inner.trim();
    if (trimmed) thinkingParts.push(trimmed);
    return '';
  });

  const extractCall = (body: string, rawFormat: ExtractedToolCall['rawFormat']): string => {
    const parsed = recoverJsonObject(body);
    if (parsed && typeof parsed.name === 'string') {
      const rawArgs = parsed.arguments ?? parsed.args;
      const args =
        rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
          ? (rawArgs as Record<string, unknown>)
          : {};
      toolCalls.push({ name: parsed.name, arguments: args, rawFormat });
      return '';
    }
    return body;
  };

  text = text.replace(/<(?:mcp_call|tool_call|api_call)>([\s\S]*?)<\/(?:mcp_call|tool_call|api_call)>/gi, (_m, inner: string) =>
    extractCall(inner, 'xml'),
  );
  text = text.replace(/\[mcp_call\]([\s\S]*?)\[\/mcp_call\]/gi, (_m, inner: string) =>
    extractCall(inner, 'bbcode'),
  );
  text = text.replace(/```mcp_call\s*([\s\S]*?)```/gi, (_m, inner: string) =>
    extractCall(inner, 'fence'),
  );

  // Strip empty <details> wrappers
  text = text.replace(/<details>\s*(?:<summary>[\s\S]*?<\/summary>)?\s*<\/details>/gi, '');

  return {
    thinking: thinkingParts.length > 0 ? thinkingParts.join('\n\n') : null,
    visibleText: text.trim(),
    toolCalls,
  };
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
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\[([^\]]+)\]\(([^)\s]+(?:\([^)]*\)[^)\s]*)*)\)|(https?:\/\/[^\s<>()]+(?:\([^\s<>()]*\)[^\s<>()]*)*))/g;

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
