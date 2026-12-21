import React, { useState } from 'react';
import { FileJson, FolderOpen } from 'lucide-react';
import { pickSystemDirectory, pickSystemFile, pickSystemSaveFile } from '../../api/dialogs';
import { isTauriRuntime } from '../../api/transport';

interface PathPickerInputProps {
  id?: string;
  label?: string;
  value: string;
  onChange: (nextPath: string) => void;
  mode: 'directory' | 'file' | 'save_file';
  placeholder?: string;
  ariaLabel?: string;
  dialogTitle?: string;
  defaultName?: string;
  filterName?: string;
  extensions?: string[];
  required?: boolean;
  className?: string;
  testId?: string;
}

export function PathPickerInput({
  id,
  label: fieldLabel,
  value,
  onChange,
  mode,
  placeholder,
  ariaLabel,
  dialogTitle,
  defaultName,
  filterName,
  extensions,
  required,
  className = '',
  testId,
}: PathPickerInputProps) {
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const isTauri = isTauriRuntime();

  const handleBrowse = async () => {
    setHint(null);
    if (!isTauri) {
      setHint('Системное окно выбора доступно в приложении mwai (ПК/Android). В превью путь можно ввести вручную.');
      return;
    }
    setBusy(true);
    try {
      let picked: string | null = null;
      if (mode === 'directory') {
        picked = await pickSystemDirectory({ title: dialogTitle, defaultPath: value });
      } else if (mode === 'file') {
        picked = await pickSystemFile({
          title: dialogTitle,
          defaultPath: value,
          filterName,
          extensions,
        });
      } else {
        picked = await pickSystemSaveFile({
          title: dialogTitle,
          defaultPath: value,
          defaultName,
          filterName,
          extensions,
        });
      }
      if (picked) {
        onChange(picked);
      }
    } catch (err) {
      setHint(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const Icon = mode === 'directory' ? FolderOpen : FileJson;
  const label = mode === 'directory' ? 'Выбрать…' : mode === 'save_file' ? 'Создать…' : 'Выбрать…';

  return (
    <div className={`space-y-1 ${className}`}>
      {fieldLabel && (
        <label htmlFor={id} className="block text-[0.6875rem] font-medium text-slate-700 dark:text-slate-300">
          {fieldLabel}
        </label>
      )}
      <div className="flex items-stretch gap-1.5">
        <input
          id={id}
          type="text"
          required={required}
          value={value}
          onChange={(e) => {
            setHint(null);
            onChange(e.target.value);
          }}
          placeholder={placeholder}
          aria-label={ariaLabel}
          data-testid={testId}
          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleBrowse()}
          title={isTauri ? (mode === 'directory' ? 'Выбрать папку через системное окно' : 'Выбрать файл через системное окно') : 'Системный выбор работает в приложении mwai'}
          data-testid={testId ? `${testId}-browse` : undefined}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white/90 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
        >
          <Icon className="h-3.5 w-3.5 mwai-accent-text" />
          <span>{busy ? '…' : label}</span>
        </button>
      </div>
      {hint && (
        <div className="text-[0.65625rem] text-amber-700 dark:text-amber-300">{hint}</div>
      )}
    </div>
  );
}
