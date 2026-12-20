import type { AgentPolicy } from '../types/mwai';
import { parseAssistantPayload, recoverJsonObject } from './parser';

export interface AgentToolCallSpec {
  name: string;
  args: Record<string, unknown>;
}

export interface AgentStepParseResult {
  thinking: string | null;
  visibleText: string;
  toolCalls: AgentToolCallSpec[];
  hasTruncatedToolCall: boolean;
}

export interface AgentToolExecutionResult {
  status: 'ok' | 'blocked' | 'error';
  tool_name: string;
  summary: string;
  output: string;
}

export const DEFAULT_MAX_AGENT_STEPS = 40;
export const MAX_AGENT_LOOP_STEPS = DEFAULT_MAX_AGENT_STEPS;
export const MAX_TRUNCATED_RETRIES = 2;

export function clampAgentMaxSteps(raw?: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_MAX_AGENT_STEPS;
  return Math.max(10, Math.min(120, Math.round(raw)));
}

const MUTATING_FILE_TOOLS = new Set([
  'project_write_file',
  'project_edit_file',
  'project_delete_file',
]);

export function hasMutatingFileTool(calls: Array<{ toolName: string; status: string }>): boolean {
  return calls.some((c) => c.status === 'ok' && MUTATING_FILE_TOOLS.has(c.toolName));
}

export function buildAgentSystemPrompt(params: {
  projectName: string;
  rootPath: string;
  policy: AgentPolicy;
  filesSummary: string[];
  allowLocalShellTool?: boolean;
  webSearchEnabled?: boolean;
  mcpPromptSection?: string;
}): string {
  const {
    projectName,
    rootPath,
    policy,
    filesSummary,
    allowLocalShellTool,
    webSearchEnabled,
    mcpPromptSection,
  } = params;
  const policyDesc =
    policy === 'plan'
      ? 'PLAN (строго только чтение: НЕ вызывай project_write_file, project_edit_file, project_delete_file, project_run_command — описывай план действий словами).'
      : policy === 'build'
        ? 'BUILD (полные права на чтение, поиск, создание, редактирование и удаление файлов внутри песочницы проекта).'
        : 'AUTO (разрешены чтение, поиск и аккуратные правки файлов внутри песочницы проекта).';

  const fileList =
    filesSummary.length > 0
      ? filesSummary.slice(0, 60).join(', ')
      : '(список файлов пока пуст — вызови project_list_files)';

  const shellLine =
    allowLocalShellTool && policy !== 'plan'
      ? `- project_run_command: {"command": "команда", "timeout_secs": 60} — выполнить shell-команду в корне проекта (опасные команды требуют подтверждения RepoBoundaryLock)`
      : `- project_run_command: отключён (либо активен режим Plan, либо не включён opt-in «Локальный shell» в настройках)`;

  const searchLine = webSearchEnabled
    ? `- web_search: {"query": "поисковый запрос", "max_results": 5} — выполнить живой поиск в интернете`
    : `- web_search: выключен в переключателе «Веб-поиск»`;

  return [
    `Ты — автономный инженер-разработчик в рабочей станции mwai.`,
    `Активный проект: ${projectName}`,
    `Корень проекта: ${rootPath}`,
    `Политика доступа: ${policyDesc}`,
    `Файлы верхнего уровня: ${fileList}`,
    ``,
    `### Доступные инструменты`,
    `Чтобы вызвать один или сразу несколько инструментов за шаг, выведи блоки строго в формате:`,
    `<tool_call>{"name": "tool_name", "args": {...}}</tool_call>`,
    `- project_list_files: {} — получить список файлов и папок проекта`,
    `- project_read_file: {"path": "относительный/путь"} — прочитать файл`,
    `- project_search_text: {"query": "текст", "max_results": 30} — найти текст по проекту`,
    `- project_write_file: {"path": "относительный/путь", "content": "полный текст"} — создать/перезаписать файл`,
    `- project_edit_file: {"path": "относительный/путь", "old_text": "точный старый фрагмент", "new_text": "новый фрагмент"} — точечная замена (1 совпадение)`,
    `- project_delete_file: {"path": "относительный/путь"} — удалить файл`,
    `- git_status: {} — проверить ветку и изменённые файлы`,
    shellLine,
    searchLine,
    ...(mcpPromptSection?.trim() ? [mcpPromptSection.trim()] : []),
    ``,
    `Правила:`,
    `1. Всегда опирайся на реальные данные из инструментов, не выдумывай содержимое файлов.`,
    `2. При необходимости прочитать или проверить несколько файлов сразу выводи несколько <tool_call>...</tool_call> блоков в одном ответе — все они выполнятся и вернутся вместе.`,
    `3. Доводи задачу до полного завершения (изучение → правки → проверка тестами/сборкой), не останавливаясь на полпути без причины.`,
    `4. Отвечай лаконично и структурно на русском языке.`,
    `5. Когда задача полностью выполнена и дополнительные вызовы инструментов не нужны, дай итоговый ответ БЕЗ тега <tool_call>.`,
  ].join('\n');
}

export function detectTruncatedToolCall(rawText: string): boolean {
  const openTagRe = /<(tool_call|mcp_call|api_call)\b[^>]*>/gi;
  let lastOpenIdx = -1;
  let lastTag = '';
  let match: RegExpExecArray | null;
  while ((match = openTagRe.exec(rawText)) !== null) {
    lastOpenIdx = match.index;
    lastTag = match[1].toLowerCase();
  }
  if (lastOpenIdx === -1) return false;
  const closeIdx = rawText.toLowerCase().indexOf(`</${lastTag}>`, lastOpenIdx);
  return closeIdx === -1;
}

export function extractAgentToolCalls(rawText: string): AgentStepParseResult {
  const hasTruncatedToolCall = detectTruncatedToolCall(rawText);
  const parsed = parseAssistantPayload(rawText);
  const toolCalls: AgentToolCallSpec[] = [];

  for (const tc of parsed.toolCalls) {
    toolCalls.push({
      name: tc.name.trim(),
      args: tc.arguments,
    });
  }

  // Fallback: support `"args"` key inside <tool_call> (parser.ts checks `"arguments"`).
  if (toolCalls.length === 0) {
    const tagRe = /<(?:tool_call|mcp_call|api_call)>([\s\S]*?)<\/(?:tool_call|mcp_call|api_call)>/gi;
    let m: RegExpExecArray | null;
    while ((m = tagRe.exec(rawText)) !== null) {
      const obj = recoverJsonObject(m[1]);
      if (obj && typeof obj.name === 'string') {
        const rawArgs = obj.args ?? obj.arguments;
        const args =
          rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
            ? (rawArgs as Record<string, unknown>)
            : {};
        toolCalls.push({ name: obj.name.trim(), args });
      }
    }
  } else {
    // Backfill args when parser.ts matched a block that used `"args"` instead of `"arguments"`.
    const tagRe = /<(?:tool_call|mcp_call|api_call)>([\s\S]*?)<\/(?:tool_call|mcp_call|api_call)>/gi;
    const rawBodies: Record<string, unknown>[] = [];
    let m: RegExpExecArray | null;
    while ((m = tagRe.exec(rawText)) !== null) {
      const obj = recoverJsonObject(m[1]);
      if (obj && typeof obj.name === 'string') {
        const rawArgs = obj.args ?? obj.arguments;
        rawBodies.push(
          rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
            ? (rawArgs as Record<string, unknown>)
            : {},
        );
      }
    }
    for (let i = 0; i < toolCalls.length && i < rawBodies.length; i++) {
      if (Object.keys(toolCalls[i].args).length === 0 && Object.keys(rawBodies[i]).length > 0) {
        toolCalls[i].args = rawBodies[i];
      }
    }
  }

  return {
    thinking: parsed.thinking,
    visibleText: parsed.visibleText,
    toolCalls,
    hasTruncatedToolCall,
  };
}

export function formatToolResultMessage(result: AgentToolExecutionResult): string {
  const maxLen = 6000;
  const output =
    result.output.length > maxLen
      ? `${result.output.slice(0, maxLen)}\n… [обрезано до ${maxLen} символов]`
      : result.output;
  return `<tool_result name="${result.tool_name}" status="${result.status}">\n${result.summary}\n${output}\n</tool_result>`;
}
