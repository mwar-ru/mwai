import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  FileCode2,
  Folder,
  FolderOpen,
  Globe,
  Pin,
  Play,
  RotateCcw,
  ShieldAlert,
  Square,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AgentPolicy,
  ProjectFileNode,
  ProjectSession,
  SettingsState,
} from '../../types/mwai';
import { isDesktopPlatform } from '../../core/platformCopy';
import { tokenizeCodeLines } from '../../core/syntaxHighlight';
import { HighlightedTokenList } from '../chat/MarkdownRenderer';

export type AgentSidePanelTab = 'none' | 'files' | 'terminal' | 'preview';

interface AgentWorkspaceBarProps {
  project: ProjectSession;
  sideTab: AgentSidePanelTab;
  pinnedFiles: boolean;
  onChangePolicy: (policy: AgentPolicy) => void;
  onChangeSideTab: (tab: AgentSidePanelTab) => void;
  onTogglePinFiles: () => void;
  onResolveApproval: (approvalId: string, decision: 'approved' | 'rejected') => void;
  onSwitchProjectPrompt: () => void;
}

export function AgentWorkspaceBar({
  project,
  sideTab,
  pinnedFiles,
  onChangePolicy,
  onChangeSideTab,
  onTogglePinFiles,
  onResolveApproval,
  onSwitchProjectPrompt,
}: AgentWorkspaceBarProps) {
  const pendingApprovals = project.approvals.filter((a) => a.status === 'pending');

  return (
    <div className="mwai-chrome shrink-0 border-b">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
        <div className="flex flex-wrap items-center gap-2 min-w-0 text-xs">
          <span className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[180px]">
            {project.name}
          </span>
          <span aria-hidden="true" className="text-slate-400">
            ·
          </span>
          <span className="font-mono text-slate-600 dark:text-slate-400">{project.gitBranch}</span>
          {project.hasAgentsMd && (
            <>
              <span aria-hidden="true" className="text-slate-400">
                ·
              </span>
              <span className="font-mono text-emerald-700 dark:text-emerald-400">
                AGENTS.md{project.agentsFilesCount > 1 ? ` (+${project.agentsFilesCount - 1})` : ''}
              </span>
            </>
          )}
          {project.gitDirOverride && (
            <>
              <span aria-hidden="true" className="hidden xl:inline text-slate-400">
                ·
              </span>
              <span
                className="hidden xl:inline font-mono text-slate-500 dark:text-slate-400 truncate max-w-[200px]"
                title={project.gitDirOverride}
              >
                --git-dir внешний
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Segmented Agent Policy [Auto | Plan | Build] */}
          <div
            role="group"
            aria-label="Политика режима Агент"
            className="flex items-center gap-0.5 rounded-lg bg-slate-200/80 p-0.5 dark:bg-slate-900"
          >
            {(['auto', 'plan', 'build'] as AgentPolicy[]).map((pol) => (
              <button
                key={pol}
                type="button"
                onClick={() => onChangePolicy(pol)}
                aria-pressed={project.policy === pol}
                className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                  project.policy === pol
                    ? pol === 'plan'
                      ? 'bg-amber-500 text-slate-950'
                      : 'mwai-accent-soft shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {pol}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onChangeSideTab(sideTab === 'files' ? 'none' : 'files')}
            aria-pressed={sideTab === 'files'}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              sideTab === 'files'
                ? 'mwai-accent-soft'
                : 'border-slate-300/80 text-slate-700 hover:bg-slate-200/60 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900'
            }`}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Файлы
          </button>

          <button
            type="button"
            onClick={() => onChangeSideTab(sideTab === 'terminal' ? 'none' : 'terminal')}
            aria-pressed={sideTab === 'terminal'}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              sideTab === 'terminal'
                ? 'mwai-accent-soft'
                : 'border-slate-300/80 text-slate-700 hover:bg-slate-200/60 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900'
            }`}
          >
            <Terminal className="h-3.5 w-3.5" />
            PTY
          </button>

          <button
            type="button"
            onClick={() => onChangeSideTab(sideTab === 'preview' ? 'none' : 'preview')}
            aria-pressed={sideTab === 'preview'}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              sideTab === 'preview'
                ? 'mwai-accent-soft'
                : 'border-slate-300/80 text-slate-700 hover:bg-slate-200/60 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            Демо
          </button>

          {sideTab === 'files' && (
            <button
              type="button"
              onClick={onTogglePinFiles}
              aria-pressed={pinnedFiles}
              title="Закрепить дерево файлов"
              aria-label="Закрепить дерево файлов"
              className={`rounded-md border p-1.5 transition-colors ${
                pinnedFiles
                  ? 'mwai-accent-soft'
                  : 'border-slate-300/80 text-slate-600 hover:bg-slate-200/60 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-900'
              }`}
            >
              <Pin className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={onSwitchProjectPrompt}
            className="rounded-md border border-slate-300/80 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200/60 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900 whitespace-nowrap"
          >
            Папка
          </button>
        </div>
      </div>

      {/* Plan policy read-only reminder */}
      {project.policy === 'plan' && (
        <div className="border-t border-amber-300/70 bg-amber-50/90 px-4 py-1.5 text-xs text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200 sm:px-6">
          Режим <strong>Plan</strong>: мутирующие операции с файлами, Git-запись и локальный shell
          строго заблокированы.
        </div>
      )}

      {/* Pending RepoBoundaryLock / dangerous action banners */}
      {pendingApprovals.map((appr) => {
        const isDanger = appr.severity === 'danger';
        return (
          <div
            key={appr.id}
            data-approval-banner="true"
            className={`flex flex-wrap items-center justify-between gap-3 border-t px-4 py-2.5 text-xs sm:px-6 ${
              isDanger
                ? 'border-rose-300 bg-rose-50 text-rose-950 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-100'
                : 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-500/40 dark:bg-amber-950/35 dark:text-amber-100'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              {isDanger ? (
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              )}
              <div className="min-w-0">
                <div className="font-semibold">{appr.title}</div>
                <div className="mt-0.5 text-[11.5px] opacity-90">
                  <code className="font-mono">{appr.command}</code> — {appr.reason}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onResolveApproval(appr.id, 'approved')}
                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 font-medium text-white hover:bg-emerald-500 whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5" />
                Одобрить
              </button>
              <button
                type="button"
                onClick={() => onResolveApproval(appr.id, 'rejected')}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap"
              >
                <X className="h-3.5 w-3.5" />
                Отклонить
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface AgentSidePanelProps {
  project: ProjectSession;
  tab: AgentSidePanelTab;
  platform: SettingsState['platform'];
  isTauri: boolean;
  ptyRunning: boolean;
  ptyShellName: string;
  onClose: () => void;
  onRunPtyCommand: (command: string) => void;
  onStartPty: () => void;
  onStopPty: () => void;
  onSendCtrlC: () => void;
  onClearPty: () => void;
  onReadProjectFile?: (relativePath: string) => Promise<string | null>;
}

function FileTreeItem({
  node,
  depth,
  selectedPath,
  onSelect,
}: {
  node: ProjectFileNode;
  depth: number;
  selectedPath: string | null;
  onSelect: (node: ProjectFileNode) => void;
}) {
  const [open, setOpen] = useState(true);
  if (node.kind === 'dir') {
    return (
      <div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          style={{ paddingLeft: `${depth * 12 + 8}px` }}
          className="flex w-full items-center gap-1.5 rounded py-1 pr-2 text-left text-xs text-slate-700 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800/60"
        >
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          <Folder className="h-3.5 w-3.5 text-amber-500" />
          <span className="truncate font-medium">{node.name}</span>
        </button>
        {open &&
          node.children?.map((child) => (
            <FileTreeItem
              key={child.path}
              node={child}
              depth={depth + 1}
              selectedPath={selectedPath}
              onSelect={onSelect}
            />
          ))}
      </div>
    );
  }
  const active = selectedPath === node.path;
  return (
    <button
      type="button"
      onClick={() => onSelect(node)}
      style={{ paddingLeft: `${depth * 12 + 22}px` }}
      className={`flex w-full items-center gap-1.5 rounded py-1 pr-2 text-left text-xs ${
        active
          ? 'mwai-accent-soft font-medium'
          : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800/60'
      }`}
    >
      <FileCode2 className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate font-mono">{node.name}</span>
    </button>
  );
}

export function AgentSidePanel({
  project,
  tab,
  platform,
  isTauri,
  ptyRunning,
  ptyShellName,
  onClose,
  onRunPtyCommand,
  onStartPty,
  onStopPty,
  onSendCtrlC,
  onClearPty,
  onReadProjectFile,
}: AgentSidePanelProps) {
  const [selectedFile, setSelectedFile] = useState<ProjectFileNode | null>(null);
  const [loadedContent, setLoadedContent] = useState<string | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileText = loadedContent ?? selectedFile?.content ?? '// Пустой файл';
  const highlightedFileLines = useMemo(() => {
    if (!selectedFile) return [];
    return tokenizeCodeLines(fileText, selectedFile.language, selectedFile.path).lines;
  }, [fileText, selectedFile]);
  const [ptyInput, setPtyInput] = useState('');
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const terminalEndRef = useRef<HTMLDivElement | null>(null);

  const desktop = isDesktopPlatform(platform);

  useEffect(() => {
    if (tab === 'terminal') {
      terminalEndRef.current?.scrollIntoView({ block: 'end' });
    }
  }, [tab, project.ptyLines.length]);

  const handleSelectFile = async (node: ProjectFileNode) => {
    setSelectedFile(node);
    setFileError(null);
    if (node.content !== undefined) {
      setLoadedContent(node.content);
      return;
    }
    if (!onReadProjectFile) {
      setLoadedContent(null);
      return;
    }
    setLoadingFile(true);
    try {
      const content = await onReadProjectFile(node.path);
      setLoadedContent(content);
    } catch (err) {
      setLoadedContent(null);
      setFileError(
        typeof err === 'string'
          ? err
          : err instanceof Error
            ? err.message
            : 'Не удалось прочитать файл',
      );
    } finally {
      setLoadingFile(false);
    }
  };

  const handlePtyKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' && cmdHistory.length > 0) {
      e.preventDefault();
      const nextIdx = historyIdx === -1 ? cmdHistory.length - 1 : Math.max(0, historyIdx - 1);
      setHistoryIdx(nextIdx);
      setPtyInput(cmdHistory[nextIdx]);
    } else if (e.key === 'ArrowDown' && historyIdx !== -1) {
      e.preventDefault();
      const nextIdx = historyIdx + 1;
      if (nextIdx >= cmdHistory.length) {
        setHistoryIdx(-1);
        setPtyInput('');
      } else {
        setHistoryIdx(nextIdx);
        setPtyInput(cmdHistory[nextIdx]);
      }
    }
  };

  if (tab === 'none') return null;

  return (
    <section
      aria-label="Инструментальная панель агента"
      className="mwai-sidebar flex flex-1 min-h-0 w-full flex-col border-t xl:flex-none xl:h-full xl:w-[390px] xl:shrink-0 xl:border-l xl:border-t-0"
    >
      <div className="flex items-center justify-between border-b border-slate-300/70 px-3.5 py-2.5 text-xs font-semibold text-slate-800 dark:border-slate-800 dark:text-slate-100">
        <span>
          {tab === 'files'
            ? 'Дерево файлов проекта'
            : tab === 'terminal'
              ? 'Интерактивный терминал (PTY)'
              : 'HTML-демо (.mwai_preview/)'}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Скрыть панель агента"
          className="rounded p-1 text-slate-500 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {tab === 'files' && (
        <div className="flex flex-1 flex-col min-h-0">
          <div className="max-h-56 overflow-y-auto border-b border-slate-300/70 p-2 dark:border-slate-800">
            {project.files.length === 0 ? (
              <p className="px-2 py-1 text-xs text-slate-500 dark:text-slate-400">
                Файлы пока не загружены или папка пуста.
              </p>
            ) : (
              project.files.map((node) => (
                <FileTreeItem
                  key={node.path}
                  node={node}
                  depth={0}
                  selectedPath={selectedFile?.path || null}
                  onSelect={(n) => {
                    void handleSelectFile(n);
                  }}
                />
              ))
            )}
          </div>
          <div className="flex-1 overflow-auto p-3">
            {selectedFile ? (
              <div>
                <div className="mb-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {selectedFile.path}
                </div>
                {loadingFile ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">Чтение файла…</p>
                ) : fileError ? (
                  <p className="text-xs text-rose-600 dark:text-rose-400">{fileError}</p>
                ) : (
                  <pre className="rounded-lg border border-slate-300/80 bg-[#edf2f7] py-2 font-mono text-xs leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 overflow-x-auto">
                    {highlightedFileLines.map((rowTokens, idx) => (
                      <div key={idx} className="flex px-3">
                        <span className="mr-3 w-7 shrink-0 select-none text-right text-slate-400 dark:text-slate-600 tabular-nums">
                          {idx + 1}
                        </span>
                        <span className="whitespace-pre-wrap break-words flex-1 min-w-0">
                          <HighlightedTokenList tokens={rowTokens} />
                        </span>
                      </div>
                    ))}
                  </pre>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Выберите файл в дереве выше для быстрого просмотра содержимого.
              </p>
            )}
          </div>
        </div>
      )}

      {tab === 'terminal' && (
        <div className="flex flex-1 flex-col min-h-0 bg-slate-950 font-mono text-xs text-slate-200">
          {/* PTY controls toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/90 px-3 py-2 font-sans text-[11px]">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  ptyRunning ? 'bg-emerald-400' : 'bg-slate-500'
                }`}
              />
              <span className="truncate text-slate-200 font-medium">
                {!desktop
                  ? 'Только на ПК'
                  : ptyRunning
                    ? `PTY: ${ptyShellName || (isTauri ? 'shell' : 'превью')}`
                    : isTauri
                      ? 'PTY остановлен'
                      : 'Превью PTY'}
              </span>
            </div>

            {desktop && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={onStartPty}
                  title={ptyRunning ? 'Перезапустить PTY-сессию' : 'Запустить PTY-сессию'}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-100 hover:bg-slate-700"
                >
                  {ptyRunning ? (
                    <>
                      <RotateCcw className="h-3 w-3" />
                      Рестарт
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3 text-emerald-400" />
                      Старт
                    </>
                  )}
                </button>
                {ptyRunning && (
                  <>
                    <button
                      type="button"
                      onClick={onSendCtrlC}
                      title="Отправить сигнал прерывания (Ctrl+C)"
                      className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 font-mono text-[10.5px] text-amber-300 hover:bg-slate-700"
                    >
                      ^C
                    </button>
                    <button
                      type="button"
                      onClick={onStopPty}
                      title="Остановить PTY"
                      aria-label="Остановить PTY"
                      className="rounded border border-slate-700 bg-slate-800 p-1 text-rose-400 hover:bg-slate-700"
                    >
                      <Square className="h-3 w-3" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={onClearPty}
                  title="Очистить буфер вывода"
                  aria-label="Очистить буфер вывода"
                  className="rounded border border-slate-700 bg-slate-800 p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>

          {!desktop ? (
            <div className="flex flex-1 flex-col items-center justify-center p-5 text-center font-sans text-xs text-slate-400">
              <Terminal className="mb-2 h-6 w-6 text-slate-500" />
              <p className="font-medium text-slate-200">
                Интерактивный PTY-терминал доступен на ПК
              </p>
              <p className="mt-1 max-w-[260px] text-[11.5px] leading-relaxed text-slate-400">
                На Android локальный shell отключён ограничениями ОС. Вы можете управлять файлами
                проекта или подключаться к ПК через Remote Host.
              </p>
            </div>
          ) : (
            <>
              <div className="flex-1 overflow-y-auto p-3 space-y-1">
                {project.ptyLines.length === 0 ? (
                  <div className="text-slate-500">
                    Буфер пуст. Введите команду ниже (например, <span className="text-slate-300">git status</span> или <span className="text-slate-300">help</span>).
                  </div>
                ) : (
                  project.ptyLines.map((line, i) => (
                    <div
                      key={i}
                      className={`whitespace-pre-wrap break-words ${
                        line.startsWith('$')
                          ? 'mwai-accent-text font-medium'
                          : line.startsWith('✓') || line.includes('Finished')
                            ? 'text-emerald-400'
                            : line.startsWith('⚠') || line.startsWith('[PTY]')
                              ? 'text-amber-300'
                              : line.startsWith('Ошибка') || line.startsWith('✗')
                                ? 'text-rose-400'
                                : 'text-slate-300'
                      }`}
                    >
                      {line}
                    </div>
                  ))
                )}
                <div ref={terminalEndRef} />
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const cmd = ptyInput.trim();
                  if (!cmd) return;
                  setCmdHistory((prev) => [...prev.slice(-39), cmd]);
                  setHistoryIdx(-1);
                  onRunPtyCommand(cmd);
                  setPtyInput('');
                }}
                className="flex items-center gap-2 border-t border-slate-800 bg-slate-900/60 px-3 py-2"
              >
                <span className="mwai-accent-text font-semibold">$</span>
                <input
                  type="text"
                  value={ptyInput}
                  onChange={(e) => setPtyInput(e.target.value)}
                  onKeyDown={handlePtyKeyDown}
                  placeholder="git status, cargo check, ls, help, clear…"
                  aria-label="Команда PTY терминала"
                  className="flex-1 bg-transparent text-slate-100 outline-none placeholder:text-slate-500"
                />
              </form>
            </>
          )}
        </div>
      )}

      {tab === 'preview' && (
        <div className="flex flex-1 flex-col min-h-0">
          <div className="border-b border-slate-300/70 px-3 py-1.5 font-mono text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
            http://127.0.0.1:4173/.mwai_preview/index.html
          </div>
          <iframe
            title="Live HTML Preview"
            sandbox=""
            srcDoc={project.previewHtml}
            className="flex-1 w-full bg-slate-950"
          />
        </div>
      )}
    </section>
  );
}
