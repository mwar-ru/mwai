import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, FileCode2 } from 'lucide-react';
import {
  computeSingleLineFitCount,
  formatGitChangeBadgeLabel,
  type GitCommitFileChange,
} from '../../core/gitHistory';
import { SearchableListPopover, type SearchableListItem } from '../ui/SearchableListPopover';

export const GIT_STATUS_BADGE_CLASS: Record<string, string> = {
  A: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  D: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
  R: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  C: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
  M: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
};

function getShortFileName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

interface GitCommitFilesBarProps {
  files: GitCommitFileChange[];
  selectedFile: string | null;
  showAllOption?: boolean;
  onSelectFile: (path: string | null) => void;
  testIdPrefix?: string;
}

export function GitCommitFilesBar({
  files,
  selectedFile,
  showAllOption = true,
  onSelectFile,
  testIdPrefix = 'git-files',
}: GitCommitFilesBarProps) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<HTMLDivElement | null>(null);
  const dropdownBtnRef = useRef<HTMLButtonElement | null>(null);
  const [availableWidth, setAvailableWidth] = useState(400);
  const [itemWidths, setItemWidths] = useState<number[]>([]);
  const [allBtnWidth, setAllBtnWidth] = useState(0);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  useEffect(() => {
    const el = rowRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const sync = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 0) setAvailableWidth(w);
    };
    sync();
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentRect?.width ?? 0);
      if (w > 0) setAvailableWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    const meas = measureRef.current;
    if (!meas) return;
    const allEl = meas.querySelector('[data-measure-all="true"]') as HTMLElement | null;
    setAllBtnWidth(allEl ? Math.ceil(allEl.getBoundingClientRect().width) : 0);
    const chipEls = Array.from(meas.querySelectorAll('[data-measure-chip="true"]')) as HTMLElement[];
    setItemWidths(chipEls.map((el) => Math.ceil(el.getBoundingClientRect().width)));
  }, [files, showAllOption]);

  const dropdownReservePx = 88;
  const chipsBudget = Math.max(0, availableWidth - (showAllOption ? allBtnWidth + 4 : 0) - dropdownReservePx);
  const fitCount = useMemo(() => {
    if (itemWidths.length !== files.length) {
      return Math.min(files.length, 1);
    }
    return computeSingleLineFitCount(itemWidths, chipsBudget, 4, 0);
  }, [itemWidths, files.length, chipsBudget]);

  const visibleFiles = files.slice(0, fitCount);
  const overflowCount = Math.max(0, files.length - fitCount);

  const dropdownItems = useMemo<SearchableListItem<string | null>[]>(() => {
    const out: SearchableListItem<string | null>[] = [];
    if (showAllOption) {
      out.push({
        id: '__all__',
        value: null,
        searchText: 'все файлы all diff',
        label: `Все файлы (${files.length})`,
        active: !selectedFile,
      });
    }
    for (const f of files) {
      out.push({
        id: f.path,
        value: f.path,
        searchText: `${f.path} ${f.oldPath ?? ''} ${formatGitChangeBadgeLabel(f.status)}`,
        title: `${formatGitChangeBadgeLabel(f.status)}: ${f.path}`,
        active: selectedFile === f.path,
        label: (
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <span
              className={`shrink-0 rounded border px-1 font-mono text-[0.5625rem] leading-tight ${
                GIT_STATUS_BADGE_CLASS[f.status] ?? GIT_STATUS_BADGE_CLASS.M
              }`}
            >
              {f.status}
            </span>
            <span className="truncate font-mono text-[0.6875rem]">{getShortFileName(f.path)}</span>
          </span>
        ),
        sublabel: f.path !== getShortFileName(f.path) ? f.path : undefined,
        trailing: (
          <span className="font-mono text-[0.59375rem]">
            <span className="text-emerald-600 dark:text-emerald-400">+{f.additions}</span>{' '}
            <span className="text-rose-600 dark:text-rose-400">-{f.deletions}</span>
          </span>
        ),
      });
    }
    return out;
  }, [files, selectedFile, showAllOption]);

  if (files.length === 0) return null;

  const selectedIsHidden =
    Boolean(selectedFile) && !visibleFiles.some((f) => f.path === selectedFile);

  return (
    <div
      ref={rowRef}
      data-testid={`${testIdPrefix}-bar`}
      className="relative flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden"
    >
      {/* Hidden single-line measurement strip */}
      <div
        ref={measureRef}
        aria-hidden="true"
        className="pointer-events-none invisible fixed -left-[9999px] top-0 flex flex-nowrap items-center gap-1 whitespace-nowrap"
      >
        {showAllOption && (
          <span data-measure-all="true" className="rounded border px-1.5 py-0.5 text-[0.65625rem] font-medium">
            Все ({files.length})
          </span>
        )}
        {files.map((f) => (
          <span
            key={f.path}
            data-measure-chip="true"
            className="inline-flex max-w-[190px] items-center gap-1 rounded border px-1.5 py-0.5 text-[0.65625rem]"
          >
            <span className="rounded border px-1 font-mono text-[0.5625rem]">{f.status}</span>
            <span className="truncate font-mono">{getShortFileName(f.path)}</span>
            <span className="font-mono text-[0.59375rem]">+{f.additions}</span>
            <span className="font-mono text-[0.59375rem]">-{f.deletions}</span>
          </span>
        ))}
      </div>

      {showAllOption && (
        <button
          type="button"
          data-testid={`${testIdPrefix}-all-btn`}
          onClick={() => onSelectFile(null)}
          className={`shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 text-[0.65625rem] font-medium transition-colors ${
            !selectedFile
              ? 'border-sky-500/40 bg-sky-500/15 text-sky-800 dark:text-sky-200'
              : 'border-slate-300/70 bg-white/70 text-slate-600 hover:bg-slate-200/60 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300'
          }`}
        >
          Все ({files.length})
        </button>
      )}

      {visibleFiles.map((f) => {
        const active = selectedFile === f.path;
        return (
          <button
            key={f.path}
            type="button"
            data-testid={`git-diff-file-chip-${f.path}`}
            onClick={() => onSelectFile(showAllOption && active ? null : f.path)}
            title={`${formatGitChangeBadgeLabel(f.status)}: ${f.path}`}
            className={`inline-flex max-w-[190px] shrink-0 items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[0.65625rem] transition-colors ${
              active
                ? 'border-sky-500/40 bg-sky-500/15 text-sky-900 dark:text-sky-100'
                : 'border-slate-300/70 bg-white/70 text-slate-700 hover:bg-slate-200/60 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300'
            }`}
          >
            <span
              className={`shrink-0 rounded border px-1 font-mono text-[0.5625rem] leading-tight ${
                GIT_STATUS_BADGE_CLASS[f.status] ?? GIT_STATUS_BADGE_CLASS.M
              }`}
            >
              {f.status}
            </span>
            <span className="truncate font-mono">{getShortFileName(f.path)}</span>
            <span className="shrink-0 font-mono text-[0.59375rem] text-emerald-600 dark:text-emerald-400">
              +{f.additions}
            </span>
            <span className="shrink-0 font-mono text-[0.59375rem] text-rose-600 dark:text-rose-400">
              -{f.deletions}
            </span>
          </button>
        );
      })}

      {(overflowCount > 0 || files.length > 0) && (
        <button
          ref={dropdownBtnRef}
          type="button"
          data-testid={`${testIdPrefix}-dropdown-btn`}
          aria-haspopup="listbox"
          aria-expanded={dropdownOpen}
          onClick={() => setDropdownOpen((v) => !v)}
          title={
            overflowCount > 0
              ? `Показать все файлы (${files.length}) с поиском и выбором стрелками`
              : 'Выбрать файл через поиск и стрелки'
          }
          className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[0.65625rem] font-medium transition-colors ${
            dropdownOpen || selectedIsHidden
              ? 'border-sky-500/45 bg-sky-500/15 text-sky-800 dark:text-sky-200'
              : 'border-slate-300/80 bg-white/75 text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:bg-slate-800'
          }`}
        >
          <FileCode2 className="h-3 w-3 shrink-0" />
          <span>
            {overflowCount > 0
              ? `Ещё ${overflowCount}`
              : selectedIsHidden && selectedFile
                ? getShortFileName(selectedFile)
                : 'Список'}
          </span>
          <ChevronDown className="h-2.5 w-2.5 opacity-65" />
        </button>
      )}

      <SearchableListPopover
        open={dropdownOpen}
        anchorEl={dropdownBtnRef.current}
        onClose={() => setDropdownOpen(false)}
        items={dropdownItems}
        onSelect={(item) => {
          onSelectFile(item.value);
          setDropdownOpen(false);
        }}
        placeholder="Поиск файла… (↑↓, Enter)"
        emptyText="Файлы не найдены"
        align="left"
        minWidth={260}
        maxWidth={380}
        testId={`${testIdPrefix}-dropdown-menu`}
        searchInputTestId={`${testIdPrefix}-dropdown-search`}
        header={
          <div className="flex items-center justify-between px-0.5 text-[0.65625rem] text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Файлы коммита ({files.length})
            </span>
            <span>↑↓ · Enter</span>
          </div>
        }
      />
    </div>
  );
}
