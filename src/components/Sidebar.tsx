import React from 'react';
import {
  FolderGit2,
  FolderPlus,
  MessageSquarePlus,
  Pencil,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ActiveRequestSlot,
  AppMode,
  ChatSession,
  ProjectSession,
} from '../types/mwai';

interface SidebarProps {
  openMobile: boolean;
  mode: AppMode;
  chatsFolder: string;
  chats: ChatSession[];
  activeChatId: string;
  projects: ProjectSession[];
  activeProjectId: string;
  activeSlots: ActiveRequestSlot[];
  keepAwakeActive: boolean;
  onCloseMobile: () => void;
  onSelectChat: (chatId: string) => void;
  onCreateChat: () => void;
  onEditChat: (chat: ChatSession) => void;
  onDeleteChat: (chatId: string) => void;
  onSelectProject: (projectId: string) => void;
  onCreateProject: () => void;
  onStopRequest: (requestId: string) => void;
}

export function Sidebar({
  openMobile,
  mode,
  chatsFolder,
  chats,
  activeChatId,
  projects,
  activeProjectId,
  activeSlots,
  keepAwakeActive,
  onCloseMobile,
  onSelectChat,
  onCreateChat,
  onEditChat,
  onDeleteChat,
  onSelectProject,
  onCreateProject,
  onStopRequest,
}: SidebarProps) {
  const sidebarBody = (
    <aside
      aria-label={mode === 'chat' ? 'Список чатов' : 'Список проектов'}
      className="flex h-full w-[268px] shrink-0 flex-col border-r border-slate-200 bg-slate-50/90 dark:border-slate-800 dark:bg-slate-900/75"
    >
      {/* Header action */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-3 dark:border-slate-800">
        {mode === 'chat' ? (
          <button
            type="button"
            onClick={onCreateChat}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-500 transition-colors whitespace-nowrap"
          >
            <MessageSquarePlus className="h-4 w-4" />
            Новый чат
          </button>
        ) : (
          <button
            type="button"
            onClick={onCreateProject}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-500 transition-colors whitespace-nowrap"
          >
            <FolderPlus className="h-4 w-4" />
            Открыть проект
          </button>
        )}
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Закрыть боковую панель"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Sub-caption showing fixed chats folder */}
      {mode === 'chat' && (
        <div className="border-b border-slate-200/80 px-3.5 py-2 text-[11px] text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
          <div className="truncate font-mono" title={chatsFolder}>
            Папка: {chatsFolder}
          </div>
        </div>
      )}

      {/* List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {mode === 'chat'
          ? chats.map((chat) => {
              const isSelected = chat.id === activeChatId;
              const isBusy = activeSlots.some(
                (s) => s.scopeType === 'chat' && s.scopeId === chat.id,
              );
              return (
                <div
                  key={chat.id}
                  className={`group flex items-start justify-between gap-1 rounded-lg px-2.5 py-2 transition-colors ${
                    isSelected
                      ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-50 dark:ring-slate-700'
                      : 'text-slate-700 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectChat(chat.id);
                      onCloseMobile();
                    }}
                    className="flex-1 min-w-0 text-left"
                  >
                    <div className="flex items-center gap-1.5">
                      {isBusy && (
                        <span
                          className="h-2 w-2 rounded-full bg-sky-500 animate-pulse shrink-0"
                          title="Идёт генерация ответа"
                        />
                      )}
                      <span className="truncate text-[13px] font-medium">{chat.title}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>{chat.messages.length} сообщ.</span>
                      <span aria-hidden="true">·</span>
                      <span>{chat.updatedAt}</span>
                      {chat.systemPrompt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-sky-600 dark:text-sky-400">Промпт</span>
                        </>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-0.5 shrink-0 opacity-80 group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => onEditChat(chat)}
                      aria-label={`Настроить чат ${chat.title}`}
                      title="Переименовать и задать системный промпт"
                      className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-800 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    {chats.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteChat(chat.id)}
                        aria-label={`Удалить чат ${chat.title}`}
                        title="Удалить чат"
                        className="rounded p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          : projects.map((proj) => {
              const isSelected = proj.id === activeProjectId;
              const isBusy = activeSlots.some(
                (s) => s.scopeType === 'agent' && s.scopeId === proj.id,
              );
              return (
                <button
                  key={proj.id}
                  type="button"
                  onClick={() => {
                    onSelectProject(proj.id);
                    onCloseMobile();
                  }}
                  className={`flex w-full flex-col rounded-lg px-2.5 py-2 text-left transition-colors ${
                    isSelected
                      ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-50 dark:ring-slate-700'
                      : 'text-slate-700 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="truncate text-[13px] font-medium">{proj.name}</span>
                    </div>
                    {isBusy && (
                      <span
                        className="h-2 w-2 rounded-full bg-sky-500 animate-pulse shrink-0"
                        title="Агент выполняет задачу"
                      />
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-mono">{proj.gitBranch}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{proj.policy}</span>
                    {proj.hasAgentsMd && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-600 dark:text-emerald-400">AGENTS.md</span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
      </div>

      {/* Live parallel tasks footer (shown ONLY when requests are genuinely active) */}
      {activeSlots.length > 0 && (
        <div className="border-t border-slate-200 bg-white/80 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
          <div className="mb-1.5 flex items-center justify-between font-semibold text-slate-700 dark:text-slate-200">
            <span className="tabular-nums">Активные запросы ({activeSlots.length})</span>
            {keepAwakeActive && (
              <span className="inline-flex items-center gap-1 text-[11px] font-normal text-amber-600 dark:text-amber-400">
                <Sun className="h-3 w-3" />
                Не спит
              </span>
            )}
          </div>
          <div className="space-y-1.5">
            {activeSlots.map((slot) => (
              <div
                key={slot.requestId}
                className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-slate-800 dark:text-slate-200">
                    {slot.scopeTitle}
                  </div>
                  <div className="truncate font-mono text-[10.5px]">{slot.model}</div>
                </div>
                <button
                  type="button"
                  onClick={() => onStopRequest(slot.requestId)}
                  className="rounded px-1.5 py-0.5 text-[11px] font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400 shrink-0"
                >
                  Стоп
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );

  return (
    <>
      <div className="hidden lg:flex h-full">{sidebarBody}</div>
      {openMobile && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{sidebarBody}</div>
        </div>
      )}
    </>
  );
}
