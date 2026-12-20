import React, { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileJson, Upload, X } from 'lucide-react';
import { SAMPLE_MWAI_GODOT_CONFIG } from '../../core/migration';
import type { GodotImportReport } from '../../types/mwai';

interface MigrationModalProps {
  open: boolean;
  onClose: () => void;
  onImportJson: (rawJson: string) => { ok: true; report: GodotImportReport } | { ok: false; error: string };
}

export function MigrationModal({ open, onClose, onImportJson }: MigrationModalProps) {
  const [rawJson, setRawJson] = useState('');
  const [report, setReport] = useState<GodotImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleRunImport = () => {
    setError(null);
    if (!rawJson.trim()) {
      setError('Вставьте JSON настроек mwai_godot или загрузите файл settings.json.');
      return;
    }
    const res = onImportJson(rawJson);
    if (res.ok) {
      setReport(res.report);
    } else {
      setError(res.error);
    }
  };

  const handleFileChange = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawJson(reader.result);
        setError(null);
      }
    };
    reader.readAsText(file);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Миграция из mwai_godot"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Миграция настроек из mwai_godot
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Переносит провайдеров, созданные проекты, MCP-серверы и слэш-команды, отбрасывая игровые модули.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть мастер миграции"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => handleFileChange(e.target.files)}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Upload className="h-3.5 w-3.5" />
              Загрузить settings.json
            </button>
            <button
              type="button"
              onClick={() => {
                setRawJson(SAMPLE_MWAI_GODOT_CONFIG);
                setError(null);
                setReport(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <FileJson className="h-3.5 w-3.5" />
              Подставить пример конфига v0.8.11
            </button>
          </div>

          <div>
            <label
              htmlFor="godot-migration-json"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Содержимое конфигурации mwai_godot (JSON)
            </label>
            <textarea
              id="godot-migration-json"
              rows={9}
              value={rawJson}
              onChange={(e) => setRawJson(e.target.value)}
              placeholder='{"vendors": [...], "recent_projects": [...], "mcp_servers": [...]}'
              className="w-full rounded-lg border border-slate-300 bg-slate-50 p-3 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-200">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {report && (
            <div className="space-y-2 rounded-lg border border-emerald-300 bg-emerald-50/80 p-3.5 text-xs text-emerald-950 dark:border-emerald-500/40 dark:bg-emerald-950/30 dark:text-emerald-100">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Миграция завершена
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1 tabular-nums sm:grid-cols-4">
                <div>Провайдеры: +{report.providersImported}</div>
                <div>Проекты: +{report.projectsImported}</div>
                <div>MCP: +{report.mcpImported}</div>
                <div>Команды: +{report.slashImported}</div>
              </div>
              {report.warnings.map((w, idx) => (
                <div key={idx} className="text-[11.5px] text-amber-800 dark:text-amber-300">
                  Примечание: {w}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900"
          >
            Закрыть
          </button>
          <button
            type="button"
            onClick={handleRunImport}
            className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500"
          >
            Импортировать в mwai
          </button>
        </div>
      </div>
    </div>
  );
}
