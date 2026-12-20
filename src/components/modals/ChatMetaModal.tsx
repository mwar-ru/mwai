import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { ChatSession } from '../../types/mwai';

interface ChatMetaModalProps {
  chat: ChatSession | null;
  onClose: () => void;
  onSave: (chatId: string, title: string, systemPrompt: string) => void;
}

export function ChatMetaModal({ chat, onClose, onSave }: ChatMetaModalProps) {
  const [title, setTitle] = useState(chat?.title || '');
  const [systemPrompt, setSystemPrompt] = useState(chat?.systemPrompt || '');

  if (!chat) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Настройки чата"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-950">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Параметры чата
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
            onSave(chat.id, title.trim(), systemPrompt);
            onClose();
          }}
          className="space-y-4"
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
            <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
              Файл истории: {chat.storageFile}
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
