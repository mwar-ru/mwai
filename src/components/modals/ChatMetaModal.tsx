import React, { useEffect, useState } from 'react';
import { FolderPlus, X } from 'lucide-react';
import type { AgentPolicy, ChatSession } from '../../types/mwai';
import { useSafeBackdropClose } from '../../core/modalBackdrop';
import { PathPickerInput } from '../ui/PathPickerInput';

export interface CreateProjectFromChatInput {
  chatId: string;
  projectName: string;
  rootPath: string;
  initialPolicy: AgentPolicy;
  includeMessages: boolean;
  includeSystemPrompt: boolean;
}

interface ChatMetaModalProps {
  chat: ChatSession | null;
  defaultProjectsDir?: string;
  onClose: () => void;
  onSave: (chatId: string, title: string, systemPrompt: string) => void;
  onCreateProjectFromChat?: (input: CreateProjectFromChatInput) => void;
}

export function ChatMetaModal({
  chat,
  defaultProjectsDir,
  onClose,
  onSave,
  onCreateProjectFromChat,
}: ChatMetaModalProps) {
  const [renderedChat, setRenderedChat] = useState<ChatSession | null>(chat);
  const [closing, setClosing] = useState(false);
  const [title, setTitle] = useState(chat?.title || '');
  const [systemPrompt, setSystemPrompt] = useState(chat?.systemPrompt || '');

  // Inline "Create project from chat" sub-form
  const [showCreateProject, setShowCreateProject] = useState(false);
  const [projectName, setProjectName] = useState(chat?.title || '');
  const [projectRootPath, setProjectRootPath] = useState('');
  const [projectPolicy, setProjectPolicy] = useState<AgentPolicy>('plan');
  const [includeMessages, setIncludeMessages] = useState(true);
  const [includeSystemPrompt, setIncludeSystemPrompt] = useState(true);

  useEffect(() => {
    if (chat) {
      setRenderedChat(chat);
      setTitle(chat.title);
      setSystemPrompt(chat.systemPrompt);
      setShowCreateProject(false);
      setProjectName(chat.title);
      setProjectRootPath('');
      setProjectPolicy('plan');
      setIncludeMessages(true);
      setIncludeSystemPrompt(true);
      setClosing(false);
    } else if (renderedChat) {
      setClosing(true);
      const timer = window.setTimeout(() => {
        setRenderedChat(null);
        setClosing(false);
      }, 155);
      return () => window.clearTimeout(timer);
    }
  }, [chat, renderedChat]);

  const backdropClose = useSafeBackdropClose(onClose);
  const activeChat = chat || renderedChat;
  if (!activeChat) return null;

  const mediaAttachmentsCount = activeChat.messages.reduce(
    (sum, m) => sum + (m.attachments?.length ?? 0),
    0,
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Настройки чата"
      {...backdropClose}
      className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px] ${
        closing ? 'mwai-anim-backdrop-out' : 'mwai-anim-backdrop-in'
      }`}
    >
      <div
        className={`flex mwai-modal-max-h w-full max-w-lg flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-950 ${
          closing ? 'mwai-anim-modal-out' : 'mwai-anim-modal-in'
        }`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-slate-800/80">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Настройки чата
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно настроек чата"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            onSave(activeChat.id, title.trim(), systemPrompt);
            onClose();
          }}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain space-y-4 p-5"
        >
          <div>
            <label
              htmlFor="chat-title-input"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Название чата
            </label>
            <input
              id="chat-title-input"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <p className="mt-1 font-mono text-[0.6875rem] text-slate-500 dark:text-slate-400">
              Файл истории: {activeChat.storageFile}
            </p>
          </div>

          <div>
            <label
              htmlFor="chat-system-prompt-input"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Внутренний системный промпт этого чата
            </label>
            <textarea
              id="chat-system-prompt-input"
              rows={5}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="Например: Отвечай на русском языке, приводи строгие примеры кода без лишних вступлений."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          {onCreateProjectFromChat && (
            <div
              data-testid="chat-to-project-section"
              className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <FolderPlus className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                    Создать проект на основе этого чата
                  </div>
                  <p className="mt-0.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                    Перенесёт контекст диалога ({activeChat.messages.length} сообщ.
                    {mediaAttachmentsCount > 0 ? `, вложений: ${mediaAttachmentsCount}` : ''}) в
                    новый проект Агента. Исходный чат останется без изменений.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="open-chat-to-project-btn"
                  onClick={() => {
                    setShowCreateProject((prev) => {
                      const next = !prev;
                      if (next && !projectName.trim()) {
                        setProjectName(title.trim() || activeChat.title);
                      }
                      return next;
                    });
                  }}
                  className="shrink-0 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 text-[0.6875rem] font-semibold text-sky-700 hover:bg-sky-500/20 dark:border-sky-400/35 dark:text-sky-300"
                >
                  {showCreateProject ? 'Скрыть' : 'Создать проект…'}
                </button>
              </div>

              {showCreateProject && (
                <div className="mt-3 space-y-3 border-t border-slate-200/80 pt-3 dark:border-slate-800/80">
                  <div>
                    <label
                      htmlFor="chat-to-project-name"
                      className="mb-1 block text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300"
                    >
                      Название проекта
                    </label>
                    <input
                      id="chat-to-project-name"
                      data-testid="chat-to-project-name"
                      type="text"
                      value={projectName}
                      onChange={(e) => setProjectName(e.target.value)}
                      placeholder={title.trim() || activeChat.title}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>

                  <PathPickerInput
                    id="chat-to-project-path"
                    mode="directory"
                    label="Папка проекта (необязательно)"
                    value={projectRootPath}
                    onChange={setProjectRootPath}
                    placeholder={
                      defaultProjectsDir
                        ? `${defaultProjectsDir.replace(/[\\/]+$/, '')}/my-project`
                        : 'Оставьте пустым для проекта без локальной папки'
                    }
                    helperText="Можно указать существующую папку с кодом или оставить пустой и привязать позже."
                    dialogTitle="Выберите папку проекта"
                    testId="chat-to-project-path"
                  />

                  <div className="space-y-1.5">
                    <div className="text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300">
                      Стартовая политика агента
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          ['plan', 'Plan (безопасно)'],
                          ['auto', 'Auto (подтверждение)'],
                          ['build', 'Build (авто-правки)'],
                          ['watch', 'Watch (только чтение)'],
                        ] as const
                      ).map(([pol, label]) => (
                        <button
                          key={pol}
                          type="button"
                          data-testid={`chat-to-project-policy-${pol}`}
                          aria-pressed={projectPolicy === pol}
                          onClick={() => setProjectPolicy(pol)}
                          className={`rounded-md border px-2 py-1 text-[0.6875rem] font-medium transition-colors ${
                            projectPolicy === pol
                              ? 'border-sky-500/60 bg-sky-500/15 text-sky-800 dark:border-sky-400/50 dark:text-sky-200'
                              : 'border-slate-300/80 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5 text-[0.6875rem] text-slate-700 dark:text-slate-300">
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        data-testid="chat-to-project-copy-messages"
                        checked={includeMessages}
                        onChange={(e) => setIncludeMessages(e.target.checked)}
                        className="h-3.5 w-3.5 accent-sky-600"
                      />
                      <span>
                        Перенести историю сообщений ({activeChat.messages.length}) и кэш медиафайлов
                      </span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        data-testid="chat-to-project-copy-prompt"
                        checked={includeSystemPrompt}
                        onChange={(e) => setIncludeSystemPrompt(e.target.checked)}
                        className="h-3.5 w-3.5 accent-sky-600"
                      />
                      <span>Перенести системный промпт чата в описание проекта</span>
                    </label>
                  </div>

                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      data-testid="chat-to-project-submit"
                      disabled={!projectName.trim()}
                      onClick={() => {
                        const trimmedName = projectName.trim();
                        if (!trimmedName) return;
                        onCreateProjectFromChat({
                          chatId: activeChat.id,
                          projectName: trimmedName,
                          rootPath: projectRootPath.trim(),
                          initialPolicy: projectPolicy,
                          includeMessages,
                          includeSystemPrompt,
                        });
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                    >
                      <FolderPlus className="h-3.5 w-3.5" />
                      Создать проект и перейти
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500"
            >
              Сохранить
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
