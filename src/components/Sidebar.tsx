import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bot,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Pin,
  PinOff,
  RefreshCw,
  Search,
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
import { filterChatsByQuery, filterProjectsByQuery } from '../core/contextualSearch';
import { isCrossProjectManagerMode } from '../core/crossAccess';
import { partitionRemoteWatchDevices } from '../core/settingsSync';
import {
  formatLastReplyDateTime,
  makeScopeActivityKey,
  summarizeUnreadCounts,
  type ScopeLastReplyMap,
  type ScopeUnreadMap,
} from '../core/scopeActivity';
import { useContextMenuBinder, type ContextMenuItem } from './ui/ContextMenu';

interface SidebarProps {
  openMobile: boolean;
  mode: AppMode;
  onChangeMode: (mode: AppMode) => void;
  chatsFolder: string;
  chats: ChatSession[];
  activeChatId: string;
  projects: ProjectSession[];
  activeProjectId: string;
  activeSlots: ActiveRequestSlot[];
  unreadByScope?: ScopeUnreadMap;
  lastReplyAtByScope?: ScopeLastReplyMap;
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
  searchOpen?: boolean;
  onSearchOpenChange?: (open: boolean) => void;
  searchFocusNonce?: number;
  pinned?: boolean;
  onTogglePin?: () => void;
}

export function Sidebar({
  openMobile,
  mode,
  onChangeMode,
  chatsFolder,
  chats,
  activeChatId,
  projects,
  activeProjectId,
  activeSlots,
  unreadByScope = {},
  lastReplyAtByScope = {},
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
  searchOpen: controlledSearchOpen,
  onSearchOpenChange,
  searchFocusNonce = 0,
  pinned = true,
  onTogglePin,
}: SidebarProps) {
  const [renderedMobile, setRenderedMobile] = useState(openMobile);
  const [chatsExpanded, setChatsExpanded] = useState(true);
  const [projectsExpanded, setProjectsExpanded] = useState(true);
  const [internalSearchOpen, setInternalSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const desktopSearchInputRef = useRef<HTMLInputElement | null>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement | null>(null);
  const bindContextMenu = useContextMenuBinder();

  const searchOpen = controlledSearchOpen ?? internalSearchOpen;
  const setSearchOpen = (next: boolean) => {
    if (onSearchOpenChange) onSearchOpenChange(next);
    else setInternalSearchOpen(next);
    if (!next) setSearchQuery('');
  };

  useEffect(() => {
    if (!searchOpen) return;
    const raf = window.requestAnimationFrame(() => {
      if (openMobile && mobileSearchInputRef.current) {
        mobileSearchInputRef.current.focus();
        mobileSearchInputRef.current.select();
      } else if (desktopSearchInputRef.current) {
        desktopSearchInputRef.current.focus();
        desktopSearchInputRef.current.select();
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [searchOpen, searchFocusNonce, openMobile]);

  const filteredChats = useMemo(() => filterChatsByQuery(chats, searchQuery), [chats, searchQuery]);
  const filteredProjects = useMemo(
    () => filterProjectsByQuery(projects, searchQuery),
    [projects, searchQuery],
  );
  const hasActiveQuery = searchQuery.trim().length > 0;
  const chatsUnreadSummary = useMemo(
    () =>
      summarizeUnreadCounts(
        unreadByScope,
        'chat',
        chats.map((c) => c.id),
      ),
    [unreadByScope, chats],
  );
  const projectsUnreadSummary = useMemo(
    () =>
      summarizeUnreadCounts(
        unreadByScope,
        'agent',
        projects.map((p) => p.id),
      ),
    [unreadByScope, projects],
  );

  const hasAnyRemoteWatchDevices = useMemo(
    () => projects.some((p) => (p.remoteWatchDevices ?? []).some((d) => d.active)),
    [projects],
  );
  const [watchPresenceNowMs, setWatchPresenceNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    setWatchPresenceNowMs(Date.now());
    if (!hasAnyRemoteWatchDevices) return;
    const timer = window.setInterval(() => {
      setWatchPresenceNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [hasAnyRemoteWatchDevices]);

  useEffect(() => {
    if (openMobile) {
      setRenderedMobile(true);
      return;
    }
    const timer = window.setTimeout(() => setRenderedMobile(false), 175);
    return () => window.clearTimeout(timer);
  }, [openMobile]);

  const renderChatsSection = () => (
    <section
      key="chats-section"
      data-testid="sidebar-chats-section"
      className="flex flex-col"
    >
      <div className="mb-1 flex items-center justify-between gap-1 px-1">
        <button
          type="button"
          onClick={() => setChatsExpanded((v) => !v)}
          className="inline-flex items-center gap-1 text-[0.6875rem] font-semibold uppercase tracking-wider text-slate-700 hover:text-slate-950 dark:text-slate-300 dark:hover:text-slate-100"
        >
          {chatsExpanded ? (
            <ChevronDown className="h-3 w-3" />
          ) : (
            <ChevronRight className="h-3 w-3" />
          )}
          <MessageSquare className="h-3 w-3" />
          <span>
            Чаты ({hasActiveQuery ? `${filteredChats.length}/${chats.length}` : chats.length})
          </span>
          {chatsUnreadSummary.unreadScopes > 0 && (
            <span
              data-testid="sidebar-chats-unread-badge"
              title={
                chatsUnreadSummary.hasError
                  ? 'Есть непрочитанные ошибки в чатах'
                  : 'Есть непрочитанные ответы в чатах'
              }
              className={`ml-0.5 inline-flex min-w-[16px] items-center justify-center rounded-full px-1 py-0 text-[0.625rem] font-semibold leading-4 tabular-nums text-white ${
                chatsUnreadSummary.hasError ? 'bg-rose-500' : 'bg-emerald-500'
              }`}
            >
              {chatsUnreadSummary.totalCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={onCreateChat}
          title="Новый чат"
          aria-label="Новый чат"
          className="rounded p-1 text-slate-600 hover:bg-slate-300/60 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <MessageSquarePlus className="h-3.5 w-3.5" />
        </button>
      </div>
      {(chatsExpanded || hasActiveQuery) && (
        <div className="space-y-1">
          {filteredChats.length === 0 ? (
            <p className="px-2 py-1.5 text-[0.71875rem] text-slate-600 dark:text-slate-400">
              Чаты не найдены
            </p>
          ) : filteredChats.map((chat) => {
            const isSelected = mode === 'chat' && chat.id === activeChatId;
            const isLastActive = mode !== 'chat' && chat.id === activeChatId;
            const isBusy = activeSlots.some(
              (s) => s.scopeType === 'chat' && s.scopeId === chat.id,
            );
            const unread = unreadByScope[makeScopeActivityKey('chat', chat.id)];
            const hasUnread = Boolean(unread && unread.count > 0);
            const hasUnreadError = Boolean(unread?.hasError);
            const lastAssistantMsg = [...chat.messages].reverse().find((m) => m.role === 'assistant');
            const lastReply = formatLastReplyDateTime(
              lastReplyAtByScope[makeScopeActivityKey('chat', chat.id)] ??
                chat.lastReplyAt ??
                unread?.lastEventAt,
              lastAssistantMsg?.createdAt || chat.updatedAt,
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
                className={`group flex items-start justify-between gap-1 rounded-lg border px-2.5 py-1.5 transition-colors ${
                  isSelected
                    ? 'mwai-accent-soft text-slate-950 shadow-xs dark:text-slate-50'
                    : hasUnreadError
                      ? 'border-rose-500/60 bg-rose-500/[0.11] text-slate-900 shadow-xs hover:bg-rose-500/[0.16] dark:border-rose-500/55 dark:bg-rose-500/[0.14] dark:text-rose-50'
                      : hasUnread
                        ? 'border-emerald-500/55 bg-emerald-500/[0.11] text-slate-900 shadow-xs hover:bg-emerald-500/[0.16] dark:border-emerald-500/50 dark:bg-emerald-500/[0.13] dark:text-emerald-50'
                        : isLastActive
                          ? 'border-slate-400/40 bg-white/55 text-slate-900 hover:bg-white/75 dark:border-slate-700/70 dark:bg-slate-800/50 dark:text-slate-100 dark:hover:bg-slate-800/75'
                          : 'border-transparent text-slate-800 hover:bg-white/45 dark:text-slate-200 dark:hover:bg-slate-800/60'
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
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {isBusy ? (
                        <span
                          className="h-2 w-2 rounded-full bg-sky-500 animate-pulse shrink-0"
                          title="Идёт генерация ответа"
                        />
                      ) : hasUnread ? (
                        <span
                          data-testid={`sidebar-chat-unread-dot-${chat.id}`}
                          className={`h-2 w-2 rounded-full shrink-0 ${
                            hasUnreadError ? 'bg-rose-500 animate-pulse' : 'bg-emerald-500'
                          }`}
                          title={hasUnreadError ? 'Непрочитанная ошибка' : 'Непрочитанный ответ'}
                        />
                      ) : null}
                      <span
                        className={`truncate text-[0.8125rem] ${hasUnread ? 'font-semibold' : 'font-medium'}`}
                      >
                        {chat.title}
                      </span>
                    </div>
                    {hasUnread && (
                      <span
                        data-testid={`sidebar-chat-unread-badge-${chat.id}`}
                        className={`shrink-0 inline-flex min-w-[16px] items-center justify-center rounded-full px-1 text-[0.625rem] font-semibold leading-4 tabular-nums text-white ${
                          hasUnreadError ? 'bg-rose-500' : 'bg-emerald-500'
                        }`}
                      >
                        {hasUnreadError ? '!' : unread!.count}
                      </span>
                    )}
                  </div>
                  <div
                    className={`mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[0.6875rem] tabular-nums ${
                      isSelected
                        ? 'text-slate-800 dark:text-slate-200'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <span>{chat.messages.length} сообщ.</span>
                    {lastReply && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span
                          data-testid={`sidebar-chat-last-reply-${chat.id}`}
                          title={`Последний ответ: ${lastReply.full}`}
                        >
                          {lastReply.short}
                        </span>
                      </>
                    )}
                    {chat.systemPrompt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="mwai-accent-text font-semibold">Промпт</span>
                      </>
                    )}
                  </div>
                </button>

                <div className="flex items-center gap-0.5 shrink-0 opacity-90 group-hover:opacity-100">
                  <button
                    type="button"
                    onClick={() => onEditChat(chat)}
                    aria-label={`Настроить чат ${chat.title}`}
                    title="Переименовать и задать системный промпт"
                    className={`rounded p-1 transition-colors ${
                      isSelected
                        ? 'text-slate-700 hover:bg-white/60 hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800/70 dark:hover:text-white'
                        : 'text-slate-600 hover:bg-slate-300/60 hover:text-slate-950 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100'
                    }`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  {chats.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteChat(chat.id)}
                      aria-label={`Удалить чат ${chat.title}`}
                      title="Удалить чат"
                      className={`rounded p-1 transition-colors ${
                        isSelected
                          ? 'text-slate-700 hover:bg-rose-500/15 hover:text-rose-700 dark:text-slate-200 dark:hover:text-rose-300'
                          : 'text-slate-600 hover:bg-rose-500/15 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400'
                      }`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  const renderProjectsSection = () => (
    <section
      key="projects-section"
      data-testid="sidebar-projects-section"
      className="flex flex-col"
    >
      <div className="mb-1 flex items-center justify-between gap-1 px-1">
        <button
          type="button"
          onClick={() => setProjectsExpanded((v) => !v)}
          className="inline-flex items-center gap-1 text-[0.6875rem] font-semibold uppercase tracking-wider text-slate-700 hover:text-slate-950 dark:text-slate-300 dark:hover:text-slate-100"
        >
          {projectsExpanded ? (
            <ChevronDown className="h-3 w-3" />
          ) : (
            <ChevronRight className="h-3 w-3" />
          )}
          <FolderGit2 className="h-3 w-3" />
          <span>
            Проекты (
            {hasActiveQuery ? `${filteredProjects.length}/${projects.length}` : projects.length})
          </span>
          {projectsUnreadSummary.unreadScopes > 0 && (
            <span
              data-testid="sidebar-projects-unread-badge"
              title={
                projectsUnreadSummary.hasError
                  ? 'Есть непрочитанные ошибки в проектах'
                  : 'Есть непрочитанные события в проектах'
              }
              className={`ml-0.5 inline-flex min-w-[16px] items-center justify-center rounded-full px-1 py-0 text-[0.625rem] font-semibold leading-4 tabular-nums text-white ${
                projectsUnreadSummary.hasError ? 'bg-rose-500' : 'bg-emerald-500'
              }`}
            >
              {projectsUnreadSummary.totalCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={onCreateProject}
          title="Открыть проект"
          aria-label="Открыть проект"
          className="rounded p-1 text-slate-600 hover:bg-slate-300/60 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <FolderPlus className="h-3.5 w-3.5" />
        </button>
      </div>
      {(projectsExpanded || hasActiveQuery) && (
        <div className="space-y-1">
          {filteredProjects.length === 0 ? (
            <p className="px-2 py-1.5 text-[0.71875rem] text-slate-600 dark:text-slate-400">
              Проекты не найдены
            </p>
          ) : filteredProjects.map((proj) => {
            const isSelected = mode === 'agent' && proj.id === activeProjectId;
            const isLastActive = mode !== 'agent' && proj.id === activeProjectId;
            const isBusy = activeSlots.some(
              (s) => s.scopeType === 'agent' && s.scopeId === proj.id,
            );
            const unread = unreadByScope[makeScopeActivityKey('agent', proj.id)];
            const hasUnread = Boolean(unread && unread.count > 0);
            const hasUnreadError = Boolean(unread?.hasError);
            const lastAssistantMsg = [...proj.messages].reverse().find((m) => m.role === 'assistant');
            const lastReply = formatLastReplyDateTime(
              lastReplyAtByScope[makeScopeActivityKey('agent', proj.id)] ??
                proj.lastReplyAt ??
                unread?.lastEventAt,
              lastAssistantMsg?.createdAt || proj.watchState?.lastCheckAt,
            );
            return (
              <div
                key={proj.id}
                data-testid={`sidebar-project-${proj.id}`}
                {...bindContextMenu(() => {
                  const items: ContextMenuItem[] = [
                    {
                      id: 'proj-open',
                      label: 'Открыть проект в Агенте',
                      icon: <FolderGit2 className="h-3.5 w-3.5" />,
                      onSelect: () => {
                        onSelectProject(proj.id);
                        onCloseMobile();
                      },
                    },
                  ];
                  if (onConfigureProject) {
                    items.push({
                      id: 'proj-config',
                      label: 'Настройки проекта…',
                      icon: <Settings2 className="h-3.5 w-3.5" />,
                      onSelect: () => onConfigureProject(proj),
                    });
                  }
                  if (onOpenProjectFolderInExplorer && proj.rootPath) {
                    items.push({
                      id: 'proj-explorer',
                      label: 'Открыть папку в проводнике',
                      icon: <FolderOpen className="h-3.5 w-3.5" />,
                      dividerBefore: true,
                      onSelect: () => onOpenProjectFolderInExplorer(proj),
                    });
                  }
                  if (proj.rootPath) {
                    items.push({
                      id: 'proj-copy-path',
                      label: 'Скопировать путь папки',
                      icon: <Copy className="h-3.5 w-3.5" />,
                      onSelect: () => {
                        navigator.clipboard?.writeText(proj.rootPath).catch(() => {});
                      },
                    });
                  }
                  if (proj.remoteRepo) {
                    items.push({
                      id: 'proj-copy-remote',
                      label: 'Скопировать удалённый репозиторий',
                      icon: <Copy className="h-3.5 w-3.5" />,
                      onSelect: () => {
                        navigator.clipboard?.writeText(proj.remoteRepo || '').catch(() => {});
                      },
                    });
                  }
                  if (onRefreshProject) {
                    items.push({
                      id: 'proj-refresh',
                      label: 'Обновить дерево файлов и Git',
                      icon: <RefreshCw className="h-3.5 w-3.5" />,
                      dividerBefore: true,
                      onSelect: () => onRefreshProject(proj.id),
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
                className={`group flex w-full items-start justify-between gap-1 rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                  isSelected
                    ? 'mwai-accent-soft text-slate-950 shadow-xs dark:text-slate-50'
                    : hasUnreadError
                      ? 'border-rose-500/60 bg-rose-500/[0.11] text-slate-900 shadow-xs hover:bg-rose-500/[0.16] dark:border-rose-500/55 dark:bg-rose-500/[0.14] dark:text-rose-50'
                      : hasUnread
                        ? 'border-emerald-500/55 bg-emerald-500/[0.11] text-slate-900 shadow-xs hover:bg-emerald-500/[0.16] dark:border-emerald-500/50 dark:bg-emerald-500/[0.13] dark:text-emerald-50'
                        : isLastActive
                          ? 'border-slate-400/40 bg-white/55 text-slate-900 hover:bg-white/75 dark:border-slate-700/70 dark:bg-slate-800/50 dark:text-slate-100 dark:hover:bg-slate-800/75'
                          : 'border-transparent text-slate-800 hover:bg-white/45 dark:text-slate-200 dark:hover:bg-slate-800/60'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectProject(proj.id);
                    onCloseMobile();
                  }}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {isBusy ? (
                        <span
                          className="h-2 w-2 shrink-0 rounded-full bg-sky-500 animate-pulse"
                          title="Агент выполняет задачу"
                        />
                      ) : hasUnread ? (
                        <span
                          data-testid={`sidebar-project-unread-dot-${proj.id}`}
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            hasUnreadError ? 'bg-rose-500 animate-pulse' : 'bg-emerald-500'
                          }`}
                          title={hasUnreadError ? 'Непрочитанная ошибка' : 'Новое событие / ответ'}
                        />
                      ) : (
                        <FolderGit2
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isSelected
                              ? 'mwai-accent-text'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        />
                      )}
                      <span
                        className={`truncate text-[0.8125rem] ${
                          hasUnread || isSelected ? 'font-semibold' : 'font-medium'
                        }`}
                      >
                        {proj.name}
                      </span>
                    </div>
                    {hasUnread && (
                      <span
                        data-testid={`sidebar-project-unread-badge-${proj.id}`}
                        className={`shrink-0 inline-flex min-w-[16px] items-center justify-center rounded-full px-1 text-[0.625rem] font-semibold leading-4 tabular-nums text-white ${
                          hasUnreadError ? 'bg-rose-500' : 'bg-emerald-500'
                        }`}
                      >
                        {hasUnreadError ? '!' : unread!.count}
                      </span>
                    )}
                  </div>
                  <div
                    className={`mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[0.6875rem] tabular-nums ${
                      isSelected
                        ? 'text-slate-800 dark:text-slate-200'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <span className="font-mono">{proj.gitBranch}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">
                      {proj.policy === 'watch'
                        ? proj.watchState?.running
                          ? 'Watch ●'
                          : 'Watch ⏸'
                        : proj.policy}
                    </span>
                    {(proj.remoteWatchDevices ?? []).some((d) => d.active) && (() => {
                      const { allActive, live, stale } = partitionRemoteWatchDevices(
                        proj.remoteWatchDevices,
                        { projectIntervalSec: proj.watchConfig?.intervalSec, nowMs: watchPresenceNowMs },
                      );
                      if (allActive.length === 0) return null;
                      const formatStaleTooltip = (list: typeof allActive) =>
                        list
                          .map((d) => {
                            const ts = Date.parse(d.updatedAt || '');
                            const mins = Number.isFinite(ts)
                              ? Math.max(1, Math.round((watchPresenceNowMs - ts) / 60_000))
                              : null;
                            const interval = d.intervalSec ?? proj.watchConfig?.intervalSec ?? 60;
                            return mins !== null
                              ? `${d.deviceName} (нет пинга ~${mins} мин, интервал ${interval} с)`
                              : d.deviceName;
                          })
                          .join(', ');

                      if (live.length === 0) {
                        return (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              data-testid={`sidebar-project-remote-watch-${proj.id}`}
                              data-watch-stale="true"
                              title={`Watch на другом устройстве не отвечает (вероятно выключено): ${formatStaleTooltip(stale)}`}
                              className="inline-flex items-center gap-0.5 font-medium text-slate-400 opacity-75 dark:text-slate-500"
                            >
                              <Eye className="h-2.5 w-2.5 shrink-0" />
                              {stale.length === 1
                                ? stale[0].deviceName
                                : `Watch: ${stale.length} устр. (неакт.)`}
                            </span>
                          </>
                        );
                      }

                      return (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            data-testid={`sidebar-project-remote-watch-${proj.id}`}
                            data-watch-stale="false"
                            title={`Watch уже включён на: ${live.map((d) => d.deviceName).join(', ')}${
                              stale.length > 0 ? ` · не отвечает: ${formatStaleTooltip(stale)}` : ''
                            } (на этом устройстве настраивается локально)`}
                            className="inline-flex items-center gap-0.5 font-medium text-sky-700 dark:text-sky-400"
                          >
                            <Eye className="h-2.5 w-2.5 shrink-0" />
                            {live.length === 1
                              ? live[0].deviceName
                              : `Watch: ${live.length} устр.`}
                          </span>
                          {stale.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                data-testid={`sidebar-project-remote-watch-stale-${proj.id}`}
                                data-watch-stale="true"
                                title={`Нет пинга Watch (вероятно устройство выключено): ${formatStaleTooltip(stale)}`}
                                className="inline-flex items-center gap-0.5 font-medium text-slate-400 opacity-75 dark:text-slate-500"
                              >
                                <Eye className="h-2.5 w-2.5 shrink-0" />
                                {stale.length === 1 ? stale[0].deviceName : `${stale.length} неакт.`}
                              </span>
                            </>
                          )}
                        </>
                      );
                    })()}
                    {isCrossProjectManagerMode(proj.crossAccess) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-sky-700 dark:text-sky-400">
                          Менеджер
                        </span>
                      </>
                    )}
                    {proj.hasAgentsMd && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-emerald-700 dark:text-emerald-400">
                          AGENTS.md
                        </span>
                      </>
                    )}
                    {lastReply && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span
                          data-testid={`sidebar-project-last-reply-${proj.id}`}
                          title={`Последний ответ: ${lastReply.full}`}
                        >
                          {lastReply.short}
                        </span>
                      </>
                    )}
                  </div>
                </button>
                {onConfigureProject && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onConfigureProject(proj);
                    }}
                    data-testid={`sidebar-project-settings-${proj.id}`}
                    aria-label={`Настройки проекта ${proj.name}`}
                    title="Настройки проекта (пути, Git, GitHub, Watch)"
                    className={`shrink-0 rounded p-1 transition-colors ${
                      isSelected
                        ? 'text-slate-700 hover:bg-white/60 hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800/70 dark:hover:text-white'
                        : 'text-slate-600 opacity-85 hover:bg-slate-300/60 hover:text-slate-950 group-hover:opacity-100 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100'
                    }`}
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  const renderSidebarBody = (isDesktopColumn: boolean) => (
    <aside
      aria-label="История чатов и проектов"
      data-search-zone="sidebar"
      data-testid={isDesktopColumn ? 'desktop-sidebar' : 'drawer-sidebar'}
      style={isDesktopColumn && widthPx ? { width: `${widthPx}px` } : undefined}
      className={`flex h-full shrink-0 flex-col border-r ${
        isDesktopColumn ? 'mwai-sidebar' : 'mwai-sidebar-drawer shadow-2xl'
      } ${isDesktopColumn && widthPx ? '' : 'w-[248px]'}`}
    >
      {/* Mode switcher: Чат | Агент (hidden automatically when sidebar is collapsed) */}
      <div className="border-b border-slate-400/25 px-2 pt-2 pb-1.5 dark:border-slate-700/55">
        <nav
          aria-label="Режим работы"
          data-testid={isDesktopColumn ? 'sidebar-mode-switcher' : 'sidebar-mode-switcher-drawer'}
          className="grid grid-cols-2 gap-1 rounded-lg bg-slate-300/45 p-0.5 backdrop-blur-sm dark:bg-slate-900/75"
        >
          <button
            type="button"
            onClick={() => onChangeMode('chat')}
            aria-pressed={mode === 'chat'}
            className={`inline-flex h-7 items-center justify-center gap-1.5 rounded-md border px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'chat'
                ? 'mwai-accent-soft shadow-xs'
                : 'border-transparent text-slate-700 hover:text-slate-950 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5 shrink-0" />
            <span>Чат</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('agent')}
            aria-pressed={mode === 'agent'}
            className={`inline-flex h-7 items-center justify-center gap-1.5 rounded-md border px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'agent'
                ? 'mwai-accent-soft shadow-xs'
                : 'border-transparent text-slate-700 hover:text-slate-950 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Bot className="h-3.5 w-3.5 shrink-0" />
            <span>Агент</span>
          </button>
        </nav>
      </div>

      {/* Header action */}
      <div className="flex items-center justify-between gap-1.5 border-b border-slate-400/30 px-2 py-1.5 dark:border-slate-700/60">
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
        {onTogglePin && (
          <button
            type="button"
            data-testid={isDesktopColumn ? 'sidebar-pin-button' : 'sidebar-pin-button-drawer'}
            onClick={onTogglePin}
            aria-pressed={pinned}
            title={
              pinned
                ? 'Открепить и свернуть левую панель (режим шторки)'
                : 'Закрепить левую панель на экране'
            }
            aria-label={pinned ? 'Открепить левую панель' : 'Закрепить левую панель'}
            className={`hidden lg:flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors ${
              pinned
                ? 'border-slate-400/45 bg-white/55 text-slate-700 hover:bg-white/85 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-200 dark:hover:bg-slate-800/80'
                : 'mwai-accent-soft'
            }`}
          >
            {pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
          </button>
        )}
        <button
          type="button"
          data-testid={isDesktopColumn ? 'sidebar-search-button-desktop' : 'sidebar-search-button'}
          onClick={() => setSearchOpen(!searchOpen)}
          aria-pressed={searchOpen}
          title="Поиск по чатам и проектам (Ctrl+F)"
          aria-label="Поиск по чатам и проектам"
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors ${
            pinned ? 'lg:hidden' : ''
          } ${
            searchOpen
              ? 'mwai-accent-soft'
              : 'border-slate-400/45 bg-white/55 text-slate-700 hover:bg-white/85 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-200 dark:hover:bg-slate-800/80'
          }`}
        >
          <Search className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          data-testid="sidebar-close-button"
          onClick={onCloseMobile}
          aria-label="Закрыть боковую панель"
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-300/60 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-slate-100 ${
            pinned ? 'lg:hidden' : ''
          }`}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Collapsible sidebar search input */}
      {searchOpen && (
        <div
          data-testid="sidebar-search-bar"
          className="flex items-center gap-1 border-b border-slate-400/30 bg-white/75 px-2 py-1.5 dark:border-slate-700/60 dark:bg-slate-950/60"
        >
          <Search className="h-3.5 w-3.5 shrink-0 text-slate-600 dark:text-slate-400" />
          <input
            ref={isDesktopColumn ? desktopSearchInputRef : mobileSearchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                setSearchOpen(false);
              }
            }}
            placeholder="Поиск чатов и проектов…"
            aria-label="Поиск по чатам и проектам"
            data-testid="sidebar-search-input"
            className="min-w-0 flex-1 bg-transparent text-xs text-slate-900 placeholder:text-slate-500 outline-none dark:text-slate-100 dark:placeholder:text-slate-400"
          />
          <button
            type="button"
            onClick={() => setSearchOpen(false)}
            aria-label="Закрыть поиск по списку"
            className="rounded p-0.5 text-slate-600 hover:bg-slate-300/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Sub-caption showing fixed chats folder */}
      {mode === 'chat' && (
        <div className="border-b border-slate-400/25 px-2.5 py-1 text-[0.65625rem] text-slate-600 dark:border-slate-700/50 dark:text-slate-400">
          <div className="truncate font-mono" title={chatsFolder}>
            Папка: {chatsFolder}
          </div>
        </div>
      )}

      {/* Dual History List: active mode section first, other section right below */}
      <div className="flex-1 overflow-y-auto p-2 space-y-3">
        {mode === 'chat' ? (
          <>
            {renderChatsSection()}
            <div className="border-t border-slate-400/30 pt-2.5 dark:border-slate-700/55">
              {renderProjectsSection()}
            </div>
          </>
        ) : (
          <>
            {renderProjectsSection()}
            <div className="border-t border-slate-400/30 pt-2.5 dark:border-slate-700/55">
              {renderChatsSection()}
            </div>
          </>
        )}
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
      {pinned && <div className="hidden lg:flex h-full shrink-0">{renderSidebarBody(true)}</div>}
      {renderedMobile &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-testid="mobile-sidebar-drawer"
            className={`fixed inset-0 z-[45] flex ${pinned ? 'lg:hidden' : ''}`}
          >
            <div
              className={`fixed inset-0 bg-slate-950/35 backdrop-blur-[1.5px] ${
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
          </div>,
          document.body,
        )}
    </>
  );
}
