import React, { useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  ensureGitConnections,
  formatGitConnectionDisplayName,
  getGitServiceMeta,
  GIT_SERVICE_META_LIST,
  normalizeGitServiceBaseUrl,
  sanitizeGitOwner,
  syncLegacyGitFieldsFromConnections,
} from '../../core/gitConnections';
import type { GitServiceConnection, GitServiceKind, SettingsState } from '../../types/mwai';
import { AnimatedSelect } from '../ui/AnimatedSelect';

interface GitConnectionsManagerProps {
  settings: SettingsState;
  onUpdateSettings: (patch: Partial<SettingsState>) => void;
  onVerifyConnection: (conn: {
    id?: string;
    service: GitServiceKind;
    url: string;
    token: string;
  }) => Promise<{ ok: boolean; owner?: string; summary: string }>;
  onNotify?: (kind: 'saved' | 'error', title: string, detail?: string) => void;
}

export function GitConnectionsManager({
  settings,
  onUpdateSettings,
  onVerifyConnection,
  onNotify,
}: GitConnectionsManagerProps) {
  const connections = ensureGitConnections(settings);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [addingNew, setAddingNew] = useState(false);

  const [draftService, setDraftService] = useState<GitServiceKind>('gitlab');
  const [draftUrl, setDraftUrl] = useState('https://gitlab.com');
  const [draftOwner, setDraftOwner] = useState('');
  const [draftLabel, setDraftLabel] = useState('');
  const [draftToken, setDraftToken] = useState('');
  const [showDraftToken, setShowDraftToken] = useState(false);

  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [noticeById, setNoticeById] = useState<
    Record<string, { ok: boolean; text: string }>
  >({});

  const commitConnections = (nextList: GitServiceConnection[]) => {
    onUpdateSettings(syncLegacyGitFieldsFromConnections(nextList));
  };

  const openEdit = (conn: GitServiceConnection) => {
    setAddingNew(false);
    setEditingId(conn.id);
    setDraftService(conn.service);
    setDraftUrl(conn.url || getGitServiceMeta(conn.service).defaultUrl);
    setDraftOwner(conn.owner ?? '');
    setDraftLabel(conn.label ?? '');
    setDraftToken(conn.token ?? '');
    setShowDraftToken(false);
  };

  const openAdd = () => {
    // Pick a sensible next service that isn't already added if possible
    const usedServices = new Set(connections.map((c) => c.service));
    const suggested =
      GIT_SERVICE_META_LIST.find((m) => !usedServices.has(m.id)) ?? GIT_SERVICE_META_LIST[1];
    setEditingId(null);
    setAddingNew(true);
    setDraftService(suggested.id);
    setDraftUrl(suggested.defaultUrl);
    setDraftOwner('');
    setDraftLabel('');
    setDraftToken('');
    setShowDraftToken(false);
  };

  const closeForm = () => {
    setAddingNew(false);
    setEditingId(null);
    setShowDraftToken(false);
  };

  const handleSaveDraft = async (verifyAfterSave: boolean) => {
    const cleanUrl = normalizeGitServiceBaseUrl(draftService, draftUrl);
    const cleanOwner = sanitizeGitOwner(draftOwner) || undefined;
    const cleanLabel = draftLabel.trim().slice(0, 80) || undefined;
    const cleanToken = draftToken.trim() || undefined;

    let targetId = editingId;
    let nextList: GitServiceConnection[];

    if (addingNew) {
      targetId = `git-conn-${draftService}-${Date.now().toString(36)}`;
      const created: GitServiceConnection = {
        id: targetId,
        service: draftService,
        url: cleanUrl,
        ...(cleanOwner ? { owner: cleanOwner } : {}),
        ...(cleanLabel ? { label: cleanLabel } : {}),
        ...(cleanToken ? { token: cleanToken } : {}),
        isDefault: connections.length === 0,
      };
      nextList = [...connections, created];
    } else if (editingId) {
      nextList = connections.map((c) =>
        c.id === editingId
          ? {
              ...c,
              service: draftService,
              url: cleanUrl,
              owner: cleanOwner,
              label: cleanLabel,
              token: cleanToken,
            }
          : c,
      );
    } else {
      return;
    }

    commitConnections(nextList);
    closeForm();

    if (verifyAfterSave && targetId && cleanToken) {
      const target = nextList.find((c) => c.id === targetId);
      if (target) {
        await handleVerifyExisting(target, nextList);
      }
    } else {
      onNotify?.('saved', 'Подключение Git-сервиса');
    }
  };

  const handleVerifyExisting = async (
    conn: GitServiceConnection,
    overrideList?: GitServiceConnection[],
  ) => {
    const token = (conn.token ?? '').trim();
    if (!token) {
      setNoticeById((prev) => ({
        ...prev,
        [conn.id]: {
          ok: false,
          text: 'Укажите токен доступа в редактировании подключения, чтобы проверить аккаунт и определить Owner.',
        },
      }));
      return;
    }
    setVerifyingId(conn.id);
    try {
      const res = await onVerifyConnection({
        id: conn.id,
        service: conn.service,
        url: conn.url,
        token,
      });
      setNoticeById((prev) => ({
        ...prev,
        [conn.id]: { ok: res.ok, text: res.summary },
      }));
      if (res.ok) {
        const baseList = overrideList ?? connections;
        const nextList = baseList.map((c) =>
          c.id === conn.id
            ? {
                ...c,
                owner: sanitizeGitOwner(res.owner) || c.owner,
                verifiedAt: new Date().toISOString(),
              }
            : c,
        );
        commitConnections(nextList);
        onNotify?.('saved', `Подключение ${formatGitConnectionDisplayName(conn)}`);
      } else {
        onNotify?.('error', 'Проверка Git-сервиса', res.summary);
      }
    } finally {
      setVerifyingId(null);
    }
  };

  const handleSetDefault = (id: string) => {
    const nextList = connections.map((c) => ({ ...c, isDefault: c.id === id }));
    commitConnections(nextList);
    onNotify?.('saved', 'Основной Git-сервис обновлён');
  };

  const handleRemove = (id: string) => {
    if (connections.length <= 1) return;
    const filtered = connections.filter((c) => c.id !== id);
    if (!filtered.some((c) => c.isDefault) && filtered.length > 0) {
      filtered[0] = { ...filtered[0], isDefault: true };
    }
    if (editingId === id) closeForm();
    commitConnections(filtered);
    onNotify?.('saved', 'Подключение Git-сервиса удалено');
  };

  const selectedMeta = getGitServiceMeta(draftService);

  return (
    <div className="space-y-2.5" data-testid="git-connections-manager">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[0.71875rem] font-semibold text-slate-800 dark:text-slate-200">
          Подключённые Git-сервисы ({connections.length})
        </div>
        <button
          type="button"
          data-testid="btn-add-git-connection"
          onClick={openAdd}
          className="inline-flex items-center gap-1 rounded-lg border border-sky-500/45 bg-sky-500/10 px-2.5 py-1 text-[0.6875rem] font-medium text-sky-700 hover:bg-sky-500/20 dark:border-sky-400/40 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25"
        >
          <Plus className="h-3 w-3" />
          Добавить подключение
        </button>
      </div>

      {/* Connected Service / Owner list */}
      <div className="space-y-2">
        {connections.map((conn) => {
          const meta = getGitServiceMeta(conn.service);
          const displayName = formatGitConnectionDisplayName(conn);
          const isEditing = editingId === conn.id;
          const isBusy = verifyingId === conn.id;
          const notice = noticeById[conn.id];
          const hasToken = Boolean(conn.token?.trim());

          return (
            <div
              key={conn.id}
              data-testid={`git-conn-card-${conn.id}`}
              className={`rounded-lg border p-2.5 transition ${
                conn.isDefault
                  ? 'border-sky-400/50 bg-sky-50/40 dark:border-sky-500/40 dark:bg-sky-950/20'
                  : 'border-slate-200 bg-white/80 dark:border-slate-800 dark:bg-slate-950/60'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[0.625rem] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {meta.shortLabel}
                    </span>
                    <span
                      data-testid={`git-conn-title-${conn.id}`}
                      className="truncate font-mono text-xs font-semibold text-slate-900 dark:text-slate-100"
                    >
                      {displayName}
                    </span>
                    {conn.isDefault && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/15 px-1.5 py-0.5 text-[0.625rem] font-medium text-sky-700 dark:text-sky-300">
                        <Star className="h-2.5 w-2.5 fill-current" />
                        По умолчанию
                      </span>
                    )}
                    <span
                      className={`rounded px-1.5 py-0.5 text-[0.625rem] font-medium ${
                        hasToken
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-200/70 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {hasToken ? 'Токен задан' : 'Без токена'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[0.65625rem] text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1 truncate">
                      <Globe className="h-3 w-3 shrink-0" />
                      {conn.url || meta.defaultUrl || 'URL не задан'}
                    </span>
                    <span>·</span>
                    <span>
                      Owner: <strong className="text-slate-700 dark:text-slate-200">{conn.owner || 'не определён'}</strong>
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {!conn.isDefault && (
                    <button
                      type="button"
                      data-testid={`git-conn-default-${conn.id}`}
                      onClick={() => handleSetDefault(conn.id)}
                      title="Сделать сервисом по умолчанию для проектов"
                      className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[0.65625rem] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Основной
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid={`git-conn-verify-${conn.id}`}
                    disabled={isBusy}
                    onClick={() => void handleVerifyExisting(conn)}
                    title="Проверить токен и определить Owner"
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[0.65625rem] text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <RefreshCw className={`h-3 w-3 ${isBusy ? 'animate-spin' : ''}`} />
                    {isBusy ? '…' : 'Проверить'}
                  </button>
                  <button
                    type="button"
                    data-testid={`git-conn-edit-${conn.id}`}
                    onClick={() => (isEditing ? closeForm() : openEdit(conn))}
                    title="Редактировать подключение"
                    className="rounded-md border border-slate-300 bg-white p-1 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    {isEditing ? <X className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                  </button>
                  {connections.length > 1 && (
                    <button
                      type="button"
                      data-testid={`git-conn-delete-${conn.id}`}
                      onClick={() => handleRemove(conn.id)}
                      title="Удалить подключение"
                      className="rounded-md border border-rose-500/35 bg-rose-500/10 p-1 text-rose-600 hover:bg-rose-500/20 dark:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {notice && (
                <div
                  className={`mt-2 rounded-md px-2 py-1 text-[0.6875rem] ${
                    notice.ok
                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'bg-amber-500/10 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {notice.text}
                </div>
              )}

              {isEditing && (
                <div className="mt-2.5 space-y-2 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                  <GitConnectionFormFields
                    service={draftService}
                    url={draftUrl}
                    owner={draftOwner}
                    label={draftLabel}
                    token={draftToken}
                    showToken={showDraftToken}
                    tokenHint={selectedMeta.tokenHint}
                    defaultUrl={selectedMeta.defaultUrl}
                    onServiceChange={(next) => {
                      const preset = getGitServiceMeta(next);
                      setDraftService(next);
                      setDraftUrl(preset.defaultUrl || '');
                    }}
                    onUrlChange={setDraftUrl}
                    onOwnerChange={setDraftOwner}
                    onLabelChange={setDraftLabel}
                    onTokenChange={setDraftToken}
                    onToggleShowToken={() => setShowDraftToken((v) => !v)}
                    onSave={() => void handleSaveDraft(false)}
                    onSaveAndVerify={() => void handleSaveDraft(true)}
                    onCancel={closeForm}
                    submitLabel="Сохранить"
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Add new connection inline form */}
      {addingNew && (
        <div
          data-testid="git-conn-add-form"
          className="space-y-2 rounded-lg border border-sky-400/50 bg-sky-50/40 p-2.5 dark:border-sky-500/40 dark:bg-sky-950/20"
        >
          <div className="flex items-center justify-between">
            <span className="text-[0.71875rem] font-semibold text-slate-900 dark:text-slate-100">
              Новое подключение Git-сервиса
            </span>
            <button
              type="button"
              onClick={closeForm}
              className="rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <GitConnectionFormFields
            service={draftService}
            url={draftUrl}
            owner={draftOwner}
            label={draftLabel}
            token={draftToken}
            showToken={showDraftToken}
            tokenHint={selectedMeta.tokenHint}
            defaultUrl={selectedMeta.defaultUrl}
            onServiceChange={(next) => {
              const preset = getGitServiceMeta(next);
              setDraftService(next);
              setDraftUrl(preset.defaultUrl || '');
            }}
            onUrlChange={setDraftUrl}
            onOwnerChange={setDraftOwner}
            onLabelChange={setDraftLabel}
            onTokenChange={setDraftToken}
            onToggleShowToken={() => setShowDraftToken((v) => !v)}
            onSave={() => void handleSaveDraft(false)}
            onSaveAndVerify={() => void handleSaveDraft(true)}
            onCancel={closeForm}
            submitLabel="Добавить"
          />
        </div>
      )}
    </div>
  );
}

interface GitConnectionFormFieldsProps {
  service: GitServiceKind;
  url: string;
  owner: string;
  label: string;
  token: string;
  showToken: boolean;
  tokenHint: string;
  defaultUrl: string;
  submitLabel: string;
  onServiceChange: (next: GitServiceKind) => void;
  onUrlChange: (val: string) => void;
  onOwnerChange: (val: string) => void;
  onLabelChange: (val: string) => void;
  onTokenChange: (val: string) => void;
  onToggleShowToken: () => void;
  onSave: () => void;
  onSaveAndVerify: () => void;
  onCancel: () => void;
}

function GitConnectionFormFields({
  service,
  url,
  owner,
  label,
  token,
  showToken,
  tokenHint,
  defaultUrl,
  submitLabel,
  onServiceChange,
  onUrlChange,
  onOwnerChange,
  onLabelChange,
  onTokenChange,
  onToggleShowToken,
  onSave,
  onSaveAndVerify,
  onCancel,
}: GitConnectionFormFieldsProps) {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <span className="block text-[0.6875rem] text-slate-600 dark:text-slate-400">
            Сервис
          </span>
          <AnimatedSelect<GitServiceKind>
            value={service}
            onChange={onServiceChange}
            ariaLabel="Выбор Git-сервиса"
            size="sm"
            options={GIT_SERVICE_META_LIST.map((m) => ({
              value: m.id,
              label: m.label,
            }))}
          />
        </div>
        <label className="space-y-1">
          <span className="block text-[0.6875rem] text-slate-600 dark:text-slate-400">
            Адрес сервиса (URL)
          </span>
          <input
            type="url"
            value={url}
            onChange={(e) => onUrlChange(e.target.value)}
            placeholder={defaultUrl || 'https://git.example.com'}
            data-testid="input-git-conn-url"
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
          />
        </label>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="block text-[0.6875rem] text-slate-600 dark:text-slate-400">
            Owner / логин (авто при проверке)
          </span>
          <input
            type="text"
            value={owner}
            onChange={(e) => onOwnerChange(e.target.value)}
            placeholder="например: mwar-ru"
            data-testid="input-git-conn-owner"
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
          />
        </label>
        <label className="space-y-1">
          <span className="block text-[0.6875rem] text-slate-600 dark:text-slate-400">
            Название (опционально)
          </span>
          <input
            type="text"
            value={label}
            onChange={(e) => onLabelChange(e.target.value)}
            placeholder="Рабочий GitLab, Личный GitHub…"
            data-testid="input-git-conn-label"
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
          />
        </label>
      </div>

      <div className="space-y-1">
        <span className="block text-[0.6875rem] text-slate-600 dark:text-slate-400">
          Токен доступа ({tokenHint})
        </span>
        <div className="relative">
          <KeyRound className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type={showToken ? 'text' : 'password'}
            value={token}
            onChange={(e) => onTokenChange(e.target.value)}
            placeholder="хранится только локально на этом устройстве"
            data-testid="input-git-conn-token"
            autoComplete="off"
            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-9 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
          />
          <button
            type="button"
            onClick={onToggleShowToken}
            aria-label={showToken ? 'Скрыть токен' : 'Показать токен'}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            {showToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        <button
          type="button"
          data-testid="btn-git-conn-save"
          onClick={onSave}
          className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1 text-[0.6875rem] font-medium text-white hover:bg-sky-500"
        >
          <CheckCircle2 className="h-3 w-3" />
          {submitLabel}
        </button>
        {token.trim() && (
          <button
            type="button"
            data-testid="btn-git-conn-save-verify"
            onClick={onSaveAndVerify}
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/45 bg-emerald-500/10 px-2.5 py-1 text-[0.6875rem] font-medium text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
          >
            <RefreshCw className="h-3 w-3" />
            Сохранить и проверить
          </button>
        )}
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[0.6875rem] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          Отмена
        </button>
      </div>
    </div>
  );
}
