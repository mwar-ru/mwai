import React from 'react';
import { FileCode2 } from 'lucide-react';
import type { GitParsedDiffFile } from '../../core/gitHistory';
import { splitTextBySearchQuery } from '../../core/feedSearch';

export function renderGitHighlightedLine(text: string, query: string, activeOffset?: number) {
  if (!query.trim()) return text;
  const { segments: parts } = splitTextBySearchQuery(text, query);
  let cursor = 0;
  return parts.map((part, idx) => {
    const start = cursor;
    cursor += part.text.length;
    if (!part.isMatch) return <React.Fragment key={idx}>{part.text}</React.Fragment>;
    const isActive = activeOffset !== undefined && start === activeOffset;
    return (
      <mark
        key={idx}
        data-active-match={isActive ? 'true' : undefined}
        className={
          isActive
            ? 'rounded-[2px] bg-amber-400 px-0.5 text-slate-950 ring-1 ring-amber-600/60'
            : 'rounded-[2px] bg-amber-300/60 px-0.5 text-slate-950 dark:bg-amber-400/35 dark:text-amber-50'
        }
      >
        {part.text}
      </mark>
    );
  });
}

interface GitDiffSectionViewProps {
  file: GitParsedDiffFile;
  searchQuery?: string;
  baseOffset?: number;
  activeMatch?: { lineIndex: number; startIndex: number } | null;
  hideHeader?: boolean;
  onFilterByFile?: (path: string) => void;
  onOpenInTree?: (path: string) => void;
}

export function GitDiffSectionView({
  file,
  searchQuery = '',
  baseOffset = 0,
  activeMatch = null,
  hideHeader = false,
  onFilterByFile,
  onOpenInTree,
}: GitDiffSectionViewProps) {
  const headerActiveOff =
    activeMatch && activeMatch.lineIndex === baseOffset ? activeMatch.startIndex : undefined;

  return (
    <div
      data-testid={`git-diff-section-${file.path}`}
      className="overflow-hidden rounded-lg border border-slate-300/75 bg-white/80 dark:border-slate-800 dark:bg-slate-950/70"
    >
      {!hideHeader && (
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-100/80 px-2.5 py-1.5 text-[0.6875rem] dark:border-slate-800 dark:bg-slate-900/90">
          <div className="flex min-w-0 items-center gap-1.5 font-sans font-medium text-slate-800 dark:text-slate-200">
            <FileCode2 className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
            <span className="truncate">
              {renderGitHighlightedLine(file.path, searchQuery, headerActiveOff)}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="font-mono text-[0.625rem]">
              <span className="text-emerald-600 dark:text-emerald-400">+{file.additions}</span>{' '}
              <span className="text-rose-600 dark:text-rose-400">-{file.deletions}</span>
            </span>
            {onFilterByFile && (
              <button
                type="button"
                onClick={() => onFilterByFile(file.path)}
                title="Показать историю только этого файла"
                className="rounded border border-slate-300/80 px-1.5 py-0.5 font-sans text-[0.625rem] text-slate-600 hover:bg-slate-200/80 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                История
              </button>
            )}
            {onOpenInTree && (
              <button
                type="button"
                onClick={() => onOpenInTree(file.path)}
                title="Открыть файл в дереве проекта"
                className="rounded border border-slate-300/80 px-1.5 py-0.5 font-sans text-[0.625rem] text-slate-600 hover:bg-slate-200/80 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Открыть
              </button>
            )}
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse font-mono text-[0.6875rem] leading-[1.45]">
          <tbody>
            {file.lines.map((line, lIdx) => {
              if (line.kind === 'meta') return null;
              const globalLineIdx = baseOffset + 1 + lIdx;
              const lineActiveOff =
                activeMatch && activeMatch.lineIndex === globalLineIdx
                  ? activeMatch.startIndex
                  : undefined;

              if (line.kind === 'hunk') {
                return (
                  <tr
                    key={lIdx}
                    className="bg-sky-500/10 text-sky-800 dark:bg-sky-500/12 dark:text-sky-300"
                  >
                    <td colSpan={3} className="whitespace-pre px-2 py-0.5 font-mono text-[0.65625rem]">
                      {renderGitHighlightedLine(line.text, searchQuery, lineActiveOff)}
                    </td>
                  </tr>
                );
              }

              const rowBg =
                line.kind === 'add'
                  ? 'bg-emerald-500/12 text-emerald-950 dark:bg-emerald-500/15 dark:text-emerald-100'
                  : line.kind === 'del'
                    ? 'bg-rose-500/12 text-rose-950 dark:bg-rose-500/15 dark:text-rose-100'
                    : 'text-slate-700 dark:text-slate-300';
              const gutterChar = line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' ';

              return (
                <tr key={lIdx} className={rowBg}>
                  <td className="w-9 select-none border-r border-slate-200/60 px-1.5 text-right text-[0.625rem] text-slate-400 dark:border-slate-800/80 dark:text-slate-500">
                    {line.oldLine ?? ''}
                  </td>
                  <td className="w-9 select-none border-r border-slate-200/60 px-1.5 text-right text-[0.625rem] text-slate-400 dark:border-slate-800/80 dark:text-slate-500">
                    {line.newLine ?? ''}
                  </td>
                  <td className="whitespace-pre px-2 py-0">
                    <span className="mr-1.5 inline-block w-2 select-none opacity-65">
                      {gutterChar}
                    </span>
                    {renderGitHighlightedLine(line.text, searchQuery, lineActiveOff)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
