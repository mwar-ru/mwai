import type {
  ChatSession,
  McpServerConfig,
  ProjectSession,
  ProviderConfig,
  SelfLearningRule,
  SettingsState,
  SlashCommandConfig,
} from '../types/mwai';
import { formatMessageTimestampFull } from './persistence';

export interface WorkspaceBackupPayload {
  format: 'mwai-backup-v2';
  exportedAt: string;
  appVersion: string;
  settings: SettingsState;
  providers: ProviderConfig[];
  mcpServers: McpServerConfig[];
  slashCommands: SlashCommandConfig[];
  selfLearningRules: SelfLearningRule[];
  chats: ChatSession[];
  projects: Array<{
    id: string;
    name: string;
    rootPath: string;
    gitDirOverride?: string;
    policy: ProjectSession['policy'];
    trustedAutoRelease?: boolean;
    messages: ProjectSession['messages'];
    plan?: ProjectSession['plan'];
  }>;
}

export function exportChatToMarkdown(chat: ChatSession): string {
  const lines: string[] = [
    `# ${chat.title}`,
    '',
    `- Обновлён: ${formatMessageTimestampFull(chat.updatedAt) || chat.updatedAt}`,
    `- Сообщений: ${chat.messages.length}`,
  ];
  if (chat.systemPrompt?.trim()) {
    lines.push(`- Системный промпт: ${chat.systemPrompt.trim()}`);
  }
  lines.push('', '---', '');

  for (const m of chat.messages) {
    const roleLabel = m.role === 'user' ? 'Вы' : m.model ? `ИИ (${m.model})` : 'ИИ';
    lines.push(`## ${roleLabel} · ${formatMessageTimestampFull(m.createdAt) || m.createdAt}`, '');
    if (m.thinking?.trim()) {
      lines.push('<details><summary>Размышления модели</summary>', '', m.thinking.trim(), '', '</details>', '');
    }
    if (m.toolCalls?.length) {
      lines.push('**Инструменты:**');
      for (const tc of m.toolCalls) {
        lines.push(`- \`${tc.toolName}\` (${tc.status}) — ${tc.summary}`);
      }
      lines.push('');
    }
    lines.push(m.content || '(пусто)', '', '---', '');
  }
  return lines.join('\n');
}

export function exportProjectToMarkdown(project: ProjectSession): string {
  const lines: string[] = [
    `# Проект: ${project.name}`,
    '',
    `- Путь: \`${project.rootPath}\``,
    `- Ветка: \`${project.gitBranch}\``,
    `- Политика: \`${project.policy}\``,
    `- Сообщений агента: ${project.messages.length}`,
    '',
  ];
  if (project.plan && project.plan.steps.length > 0) {
    lines.push(`## План: ${project.plan.title}`, '', `Цель: ${project.plan.goal}`, '');
    for (const s of project.plan.steps) {
      const box = s.status === 'done' ? '[x]' : s.status === 'in_progress' ? '[~]' : '[ ]';
      lines.push(`- ${box} **${s.id}**: ${s.title}${s.aiNote ? ` — *${s.aiNote}*` : ''}`);
    }
    if (project.plan.comments.length > 0) {
      lines.push('', '### Комментарии к плану', '');
      for (const c of project.plan.comments) {
        lines.push(`- **${c.author === 'user' ? 'Пользователь' : 'ИИ'}**${c.stepId ? ` (${c.stepId})` : ''}: ${c.text}`);
      }
    }
    lines.push('');
  }
  lines.push('---', '');
  for (const m of project.messages) {
    const label = m.role === 'user'
      ? m.isSystemTrigger
        ? 'Система'
        : 'Вы'
      : `Агент${m.stepNumber ? ` (шаг ${m.stepNumber})` : ''}`;
    lines.push(`## ${label} · ${formatMessageTimestampFull(m.createdAt) || m.createdAt}`, '');
    if (m.toolCalls?.length) {
      for (const tc of m.toolCalls) {
        lines.push(`- Инструмент \`${tc.toolName}\` [${tc.status}]: ${tc.summary}`);
      }
      lines.push('');
    }
    lines.push(m.content || '(пусто)', '', '---', '');
  }
  return lines.join('\n');
}

export function buildWorkspaceBackupJson(input: {
  appVersion: string;
  settings: SettingsState;
  providers: ProviderConfig[];
  mcpServers: McpServerConfig[];
  slashCommands: SlashCommandConfig[];
  selfLearningRules: SelfLearningRule[];
  chats: ChatSession[];
  projects: ProjectSession[];
}): string {
  const payload: WorkspaceBackupPayload = {
    format: 'mwai-backup-v2',
    exportedAt: new Date().toISOString(),
    appVersion: input.appVersion,
    settings: input.settings,
    providers: input.providers.map((p) => ({ ...p })),
    mcpServers: input.mcpServers,
    slashCommands: input.slashCommands,
    selfLearningRules: input.selfLearningRules,
    chats: input.chats,
    projects: input.projects.map((p) => ({
      id: p.id,
      name: p.name,
      rootPath: p.rootPath,
      gitDirOverride: p.gitDirOverride,
      policy: p.policy,
      trustedAutoRelease: p.trustedAutoRelease,
      messages: p.messages,
      plan: p.plan,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export function parseWorkspaceBackupJson(rawJson: string): WorkspaceBackupPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    throw new Error(`Некорректный JSON бэкапа: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Файл бэкапа не содержит объект конфигурации');
  }
  const obj = parsed as Partial<WorkspaceBackupPayload>;
  if (obj.format !== 'mwai-backup-v2' && !Array.isArray(obj.chats) && !Array.isArray(obj.providers)) {
    throw new Error('Неподдерживаемый формат файла бэкапа mwai');
  }
  return {
    format: 'mwai-backup-v2',
    exportedAt: obj.exportedAt || new Date().toISOString(),
    appVersion: obj.appVersion || '0.0.0',
    settings: obj.settings as SettingsState,
    providers: Array.isArray(obj.providers) ? obj.providers : [],
    mcpServers: Array.isArray(obj.mcpServers) ? obj.mcpServers : [],
    slashCommands: Array.isArray(obj.slashCommands) ? obj.slashCommands : [],
    selfLearningRules: Array.isArray(obj.selfLearningRules) ? obj.selfLearningRules : [],
    chats: Array.isArray(obj.chats) ? obj.chats : [],
    projects: Array.isArray(obj.projects) ? obj.projects : [],
  };
}

export function triggerTextFileDownload(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
