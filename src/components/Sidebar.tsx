import React, { useEffect, useState } from 'react';
import {
  Copy,
  Download,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  MessageSquarePlus,
  Pencil,
  RefreshCw,
  Settings2,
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
import { useContextMenuBinder, type ContextMenuItem } from './ui/ContextMenu';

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
  onExportChatMarkdown?: (chatId: string) => void;
  onOpenProjectFolderInExplorer?: (project: ProjectSession) => void;
  onConfigureProject?: (project: ProjectSession) => void;
  onRefreshProject?: (projectId: string) => void;
  onDeleteProject?: (projectId: string) => void;
  onStopRequest: (requestId: string) => void;
  widthPx?: number;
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
  onExportChatMarkdown,
  onOpenProjectFolderInExplorer,
  onConfigureProject,
  onRefreshProject,
  onDeleteProject,
  onStopRequest,
  widthPx,
}: SidebarProps) {
  const [renderedMobile, setRenderedMobile] = useState(openMobile);
  const bindContextMenu = useContextMenuBinder();

  useEffect(() => {
    if (openMobile) {
      setRenderedMobile(true);
      return;
    }
    const timer = window.setTimeout(() => setRenderedMobile(false), 175);
    return () => window.clearTimeout(timer);
  }, [openMobile]);

  const renderSidebarBody = (isDesktopColumn: boolean) => (
    <aside
      aria-label={mode === 'chat' ? 'Список чатов' : 'Список проектов'}
      data-testid={isDesktopColumn ? 'desktop-sidebar' : undefined}
      style={isDesktopColumn && widthPx ? { width: `${widthPx}px` } : undefined}
      className={`flex h-full shrink-0 flex-col border-r mwai-sidebar ${
        isDesktopColumn && widthPx ? '' : 'w-[248px]'
      }`}
    >
      {/* Header action */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-400/20 px-2.5 py-2 dark:border-slate-700/50">
        {mode === 'chat' ? (
          <button
            type="button"
            onClick={onCreateChat}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg mwai-accent-btn px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            Новый чат
          </button>
        ) : (
          <button
            type="button"
            onClick={onCreateProject}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg mwai-accent-btn px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            Открыть проект
          </button>
        )}
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Закрыть боковую панель"
          className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800/70 lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Sub-caption showing fixed chats folder */}
      {mode === 'chat' && (
        <div className="border-b border-slate-400/15 px-3 py-1.5 text-[0.65625rem] text-slate-500 dark:border-slate-700/40 dark:text-slate-400">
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
                  data-testid={`sidebar-chat-${chat.id}`}
                  {...bindContextMenu(() => {
                    const items: ContextMenuItem[] = [
                      {
                        id: 'chat-open',
                        label: 'Открыть чат',
                        icon: <MessageSquarePlus className="h-3.5 w-3.5" />,
                        onSelect: () => {
                          onSelectChat(chat.id);
                          onCloseMobile();
                        },
                      },
                      {
                        id: 'chat-edit',
                        label: 'Название и системный промпт',
                        icon: <Pencil className="h-3.5 w-3.5" />,
                        onSelect: () => onEditChat(chat),
                      },
                    ];
                    if (onExportChatMarkdown) {
                      items.push({
                        id: 'chat-export-md',
                        label: 'Экспорт в Markdown',
                        icon: <Download className="h-3.5 w-3.5" />,
                        onSelect: () => onExportChatMarkdown(chat.id),
                      });
                    }
                    if (chats.length > 1) {
                      items.push({
                        id: 'chat-delete',
                        label: 'Удалить чат',
                        icon: <Trash2 className="h-3.5 w-3.5" />,
                        danger: true,
                        dividerBefore: true,
                        onSelect: () => onDeleteChat(chat.id),
                      });
                    }
                    return { title: chat.title, items };
                  })}
                  className={`group flex items-start justify-between gap-1 rounded-lg border px-2.5 py-2 transition-colors ${
                    isSelected
                      ? 'mwai-accent-soft text-slate-900 shadow-xs dark:text-slate-50'
                      : 'border-transparent text-slate-700 hover:bg-slate-300/40 dark:text-slate-300 dark:hover:bg-slate-800/60'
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
                      <span className="truncate text-[0.8125rem] font-medium">{chat.title}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[0.6875rem] text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>{chat.messages.length} сообщ.</span>
                      <span aria-hidden="true">·</span>
                      <span>{chat.updatedAt}</span>
                      {chat.systemPrompt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="mwai-accent-text font-medium">Промпт</span>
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
                  data-testid={`sidebar-project-${proj.id}`}
                  onClick={() => {
                    onSelectProject(proj.id);
                    onCloseMobile();
                  }}
                  {...bindContextMenu(() => {
                    const items: ContextMenuItem[] = [
                      {
                        id: 'proj-open',
                        label: 'Открыть проект',
                        icon: <FolderGit2 className="h-3.5 w-3.5" />,
                        onSelect: () => {
                          onSelectProject(proj.id);
                          onCloseMobile();
                        },
                      },
                    ];
                    if (onOpenProjectFolderInExplorer) {
                      items.push({
                        id: 'proj-explorer',
                        label: 'Открыть папку в проводнике',
                        icon: <FolderOpen className="h-3.5 w-3.5" />,
                        onSelect: () => onOpenProjectFolderInExplorer(proj),
                      });
                    }
                    items.push({
                      id: 'proj-copy-path',
                      label: 'Скопировать путь папки',
                      icon: <Copy className="h-3.5 w-3.5" />,
                      onSelect: () => {
                        navigator.clipboard?.writeText(proj.rootPath).catch(() => {});
                      },
                    });
                    if (onRefreshProject) {
                      items.push({
                        id: 'proj-refresh',
                        label: 'Обновить дерево файлов и Git',
                        icon: <RefreshCw className="h-3.5 w-3.5" />,
                        dividerBefore: true,
                        onSelect: () => onRefreshProject(proj.id),
                      });
                    }
                    if (onConfigureProject) {
                      items.push({
                        id: 'proj-config',
                        label: 'Настроить папку и --git-dir',
                        icon: <Settings2 className="h-3.5 w-3.5" />,
                        onSelect: () => onConfigureProject(proj),
                      });
                    }
                    if (onDeleteProject && projects.length > 1) {
                      items.push({
                        id: 'proj-delete',
                        label: 'Убрать проект из списка',
                        icon: <Trash2 className="h-3.5 w-3.5" />,
                        danger: true,
                        dividerBefore: true,
                        onSelect: () => onDeleteProject(proj.id),
                      });
                    }
                    return { title: proj.name, items };
                  })}
                  className={`flex w-full flex-col rounded-lg border px-2.5 py-2 text-left transition-colors ${
                    isSelected
                      ? 'mwai-accent-soft text-slate-900 shadow-xs dark:text-slate-50'
                      : 'border-transparent text-slate-700 hover:bg-slate-300/40 dark:text-slate-300 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="truncate text-[0.8125rem] font-medium">{proj.name}</span>
                    </div>
                    {isBusy && (
                      <span
                        className="h-2 w-2 rounded-full bg-sky-500 animate-pulse shrink-0"
                        title="Агент выполняет задачу"
                      />
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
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
        <div className="border-t border-slate-400/20 bg-white/45 p-2.5 pb-12 text-xs backdrop-blur-sm dark:border-slate-700/50 dark:bg-slate-950/45 lg:pb-11">
          <div className="mb-1.5 flex items-center justify-between font-semibold text-slate-700 dark:text-slate-200">
            <span className="tabular-nums">Активные запросы ({activeSlots.length})</span>
            {keepAwakeActive && (
              <span className="inline-flex items-center gap-1 text-[0.6875rem] font-normal text-amber-600 dark:text-amber-400">
                <Sun className="h-3 w-3" />
                Не спит
              </span>
            )}
          </div>
          <div className="space-y-1.5">
            {activeSlots.map((slot) => (
              <div
                key={slot.requestId}
                className="flex items-center justify-between gap-2 text-[0.6875rem] text-slate-600 dark:text-slate-400"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-slate-800 dark:text-slate-200">
                    {slot.scopeTitle}
                  </div>
                  <div className="truncate font-mono text-[0.65625rem]">{slot.model}</div>
                </div>
                <button
                  type="button"
                  onClick={() => onStopRequest(slot.requestId)}
                  className="rounded px-1.5 py-0.5 text-[0.6875rem] font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400 shrink-0"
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
      <div className="hidden lg:flex h-full">{renderSidebarBody(true)}</div>
      {renderedMobile && (
        <div
          data-testid="mobile-sidebar-drawer"
          className="fixed inset-0 z-40 flex lg:hidden"
        >
          <div
            className={`fixed inset-0 bg-slate-950/50 backdrop-blur-[1px] ${
              openMobile ? 'mwai-anim-backdrop-in' : 'mwai-anim-backdrop-out pointer-events-none'
            }`}
            onClick={(e) => {
              if (e.target === e.currentTarget) onCloseMobile();
            }}
            aria-hidden="true"
          />
          <div
            className={`relative z-10 h-full ${
              openMobile ? 'mwai-anim-drawer-left-in' : 'mwai-anim-drawer-left-out pointer-events-none'
            }`}
          >
            {renderSidebarBody(false)}
          </div>
        </div>
      )}
    </>
  );
}
