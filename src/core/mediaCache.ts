import type {
  AppMode,
  AttachmentItem,
  ChatSession,
  MessageItem,
  ProjectSession,
  SettingsState,
} from '../types/mwai';
import { invokeBackend, isTauriRuntime } from '../api/transport';
import { extractBase64FromDataUrl } from './attachmentsSearch';

export type MediaCacheScopeType = AppMode;

const MEDIA_CACHE_IDB_NAME = 'mwai_media_cache_v1';
const MEDIA_CACHE_IDB_STORE = 'media_items';

interface StoredIdbMediaRecord {
  key: string; // `${scopeType}::${scopeId}::${cacheKey}`
  scopeKey: string; // `${scopeType}::${scopeId}`
  cacheKey: string;
  dataUrl: string;
  updatedAt: number;
}

const memoryFallbackStore = new Map<string, StoredIdbMediaRecord>();

export function sanitizeMediaSegment(raw: string, fallback = 'item'): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 72);
  return cleaned || fallback;
}

export function inferMediaFileExtension(
  mimeType?: string | null,
  fileName?: string | null,
  kind?: AttachmentItem['kind'],
): string {
  const cleanMime = (mimeType ?? '').toLowerCase().split(';')[0].trim();
  const mimeMap: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/svg+xml': 'svg',
    'image/bmp': 'bmp',
    'audio/wav': 'wav',
    'audio/x-wav': 'wav',
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/ogg': 'ogg',
    'audio/webm': 'webm',
    'audio/mp4': 'm4a',
    'audio/x-m4a': 'm4a',
    'audio/flac': 'flac',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'application/pdf': 'pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
    'application/vnd.oasis.opendocument.text': 'odt',
    'application/vnd.oasis.opendocument.spreadsheet': 'ods',
    'application/vnd.oasis.opendocument.presentation': 'odp',
    'application/rtf': 'rtf',
    'application/epub+zip': 'epub',
    'text/csv': 'csv',
  };
  if (cleanMime && mimeMap[cleanMime]) {
    return mimeMap[cleanMime];
  }
  const cleanName = (fileName ?? '').trim();
  const dotIdx = cleanName.lastIndexOf('.');
  if (dotIdx > 0 && dotIdx < cleanName.length - 1) {
    const ext = cleanName
      .slice(dotIdx + 1)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 8);
    if (ext) return ext;
  }
  switch (kind) {
    case 'image':
      return 'png';
    case 'audio':
      return 'wav';
    case 'video':
      return 'mp4';
    case 'pdf':
      return 'pdf';
    default:
      return 'bin';
  }
}

export function isBinaryCacheableAttachment(
  att: Pick<AttachmentItem, 'kind' | 'dataUrl' | 'dataBase64' | 'mediaCacheKey'>,
): boolean {
  if (
    att.kind === 'image' ||
    att.kind === 'audio' ||
    att.kind === 'video' ||
    att.kind === 'pdf' ||
    att.kind === 'document'
  ) {
    return Boolean(att.dataBase64 || att.dataUrl || att.mediaCacheKey);
  }
  return false;
}

export function buildMediaCacheKey(
  att: Pick<AttachmentItem, 'id' | 'mimeType' | 'name' | 'kind' | 'mediaCacheKey'>,
): string {
  if (att.mediaCacheKey && att.mediaCacheKey.trim()) {
    return att.mediaCacheKey.trim();
  }
  const stem = sanitizeMediaSegment(att.id || att.name || 'media', 'media');
  const ext = inferMediaFileExtension(att.mimeType, att.name, att.kind);
  return `${stem}.${ext}`;
}

export function collectReferencedMediaKeys(messages: MessageItem[]): string[] {
  const keys = new Set<string>();
  for (const msg of messages) {
    if (!Array.isArray(msg.attachments)) continue;
    for (const att of msg.attachments) {
      if (att.mediaCacheKey && att.mediaCacheKey.trim()) {
        keys.add(att.mediaCacheKey.trim());
      }
    }
  }
  return Array.from(keys);
}

/**
 * Resolves the optional user-configured history folder where media cache should ALSO be mirrored
 * so cloud sync (e.g. OneDrive) can sync attachments alongside chat/project JSON history.
 * Returns null if the feature toggle is off or the folder path is unset/placeholder.
 */
export function resolveHistoryMediaBaseDir(
  scopeType: MediaCacheScopeType,
  settings: Pick<
    SettingsState,
    | 'chatsFolder'
    | 'projectsContextFolder'
    | 'saveChatMediaToHistoryFolder'
    | 'saveProjectMediaToHistoryFolder'
  >,
): string | null {
  if (scopeType === 'chat') {
    if (!settings.saveChatMediaToHistoryFolder) return null;
    const dir = (settings.chatsFolder ?? '').trim();
    if (!dir || dir.includes('<AppData>')) return '';
    return dir;
  }
  if (!settings.saveProjectMediaToHistoryFolder) return null;
  const projDir = (settings.projectsContextFolder ?? '').trim();
  if (projDir && !projDir.includes('<AppData>')) {
    return projDir;
  }
  const chatsDir = (settings.chatsFolder ?? '').trim();
  if (chatsDir && !chatsDir.includes('<AppData>')) {
    return chatsDir;
  }
  return '';
}

export function isHistoryMediaMirrorEnabled(
  scopeType: MediaCacheScopeType,
  settings: Pick<
    SettingsState,
    'saveChatMediaToHistoryFolder' | 'saveProjectMediaToHistoryFolder'
  >,
): boolean {
  return scopeType === 'chat'
    ? Boolean(settings.saveChatMediaToHistoryFolder)
    : Boolean(settings.saveProjectMediaToHistoryFolder);
}

/**
 * Strips heavy inline `dataUrl` / `dataBase64` blobs from messages before writing to localStorage
 * (keeping `mediaCacheKey` intact) so the 5 MB localStorage quota is never exceeded while
 * all attachments rehydrate cleanly from the media cache on reload.
 */
export function stripBinaryAttachmentsForLocalStorage(messages: MessageItem[]): MessageItem[] {
  let changed = false;
  const next = messages.map((msg) => {
    if (!msg.attachments || msg.attachments.length === 0) return msg;
    let attChanged = false;
    const slimAtts = msg.attachments.map((att) => {
      if (!att.dataUrl && !att.dataBase64) return att;
      attChanged = true;
      const cacheKey = att.mediaCacheKey || (isBinaryCacheableAttachment(att) ? buildMediaCacheKey(att) : undefined);
      return {
        ...att,
        ...(cacheKey ? { mediaCacheKey: cacheKey } : {}),
        dataUrl: undefined,
        dataBase64: undefined,
      };
    });
    if (!attChanged) return msg;
    changed = true;
    return { ...msg, attachments: slimAtts };
  });
  return changed ? next : messages;
}

export function stripBinaryFromChatsForLocalStorage(chats: ChatSession[]): ChatSession[] {
  return chats.map((c) => {
    const slim = stripBinaryAttachmentsForLocalStorage(c.messages);
    return slim === c.messages ? c : { ...c, messages: slim };
  });
}

export function stripBinaryFromProjectsForLocalStorage(
  projects: ProjectSession[],
): ProjectSession[] {
  return projects.map((p) => {
    const slim = stripBinaryAttachmentsForLocalStorage(p.messages);
    return slim === p.messages ? p : { ...p, messages: slim };
  });
}

/**
 * Builds initial project description and cloned conversation history when converting
 * an existing chat session into a new agent project.
 */
export function buildProjectSeedFromChat(
  chat: ChatSession,
  opts: {
    projectName: string;
    includeMessages: boolean;
    includeSystemPrompt: boolean;
  },
): {
  description: string;
  initialMessages: MessageItem[];
  referencedMediaKeys: string[];
} {
  const parts: string[] = [];
  if (opts.includeSystemPrompt && chat.systemPrompt.trim()) {
    parts.push(chat.systemPrompt.trim());
  }
  const sourceTitle = chat.title.trim();
  if (sourceTitle && sourceTitle !== opts.projectName.trim()) {
    parts.push(`Создано на основе чата «${sourceTitle}».`);
  } else if (parts.length === 0) {
    parts.push(`Создано на основе чата «${sourceTitle || opts.projectName.trim()}».`);
  }

  const initialMessages: MessageItem[] = opts.includeMessages
    ? chat.messages.map((m) => ({
        ...m,
        interrupted: undefined,
        attachments: m.attachments
          ? m.attachments.map((att) => ({ ...att }))
          : undefined,
      }))
    : [];

  const referencedMediaKeys = collectReferencedMediaKeys(initialMessages);

  return {
    description: parts.join('\n\n'),
    initialMessages,
    referencedMediaKeys,
  };
}

// ============================================================================
// IndexedDB storage backend (Web / Android WebView / Dev Preview fallback)
// ============================================================================

function makeIdbScopeKey(scopeType: MediaCacheScopeType, scopeId: string): string {
  return `${scopeType}::${sanitizeMediaSegment(scopeId, 'default')}`;
}

function makeIdbRecordKey(
  scopeType: MediaCacheScopeType,
  scopeId: string,
  cacheKey: string,
): string {
  return `${makeIdbScopeKey(scopeType, scopeId)}::${cacheKey}`;
}

function openMediaIdb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(MEDIA_CACHE_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(MEDIA_CACHE_IDB_STORE)) {
          const store = db.createObjectStore(MEDIA_CACHE_IDB_STORE, { keyPath: 'key' });
          store.createIndex('scopeKey', 'scopeKey', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPutRecord(record: StoredIdbMediaRecord): Promise<void> {
  memoryFallbackStore.set(record.key, record);
  const db = await openMediaIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(MEDIA_CACHE_IDB_STORE, 'readwrite');
      tx.objectStore(MEDIA_CACHE_IDB_STORE).put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function idbGetRecord(key: string): Promise<StoredIdbMediaRecord | null> {
  const mem = memoryFallbackStore.get(key);
  if (mem) return mem;
  const db = await openMediaIdb();
  if (!db) return null;
  return await new Promise<StoredIdbMediaRecord | null>((resolve) => {
    try {
      const tx = db.transaction(MEDIA_CACHE_IDB_STORE, 'readonly');
      const req = tx.objectStore(MEDIA_CACHE_IDB_STORE).get(key);
      req.onsuccess = () => {
        const res = (req.result as StoredIdbMediaRecord | undefined) ?? null;
        if (res) memoryFallbackStore.set(res.key, res);
        db.close();
        resolve(res);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function idbDeleteScope(scopeKey: string, keepCacheKeys?: Set<string>): Promise<void> {
  for (const [k, rec] of memoryFallbackStore.entries()) {
    if (rec.scopeKey === scopeKey && (!keepCacheKeys || !keepCacheKeys.has(rec.cacheKey))) {
      memoryFallbackStore.delete(k);
    }
  }
  const db = await openMediaIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(MEDIA_CACHE_IDB_STORE, 'readwrite');
      const store = tx.objectStore(MEDIA_CACHE_IDB_STORE);
      const index = store.index('scopeKey');
      const cursorReq = index.openCursor(IDBKeyRange.only(scopeKey));
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) return;
        const rec = cursor.value as StoredIdbMediaRecord;
        if (!keepCacheKeys || !keepCacheKeys.has(rec.cacheKey)) {
          cursor.delete();
        }
        cursor.continue();
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

// ============================================================================
// Unified Cross-Platform Media Cache API (Tauri Disk + IndexedDB)
// ============================================================================

export async function persistAttachmentsToMediaCache(input: {
  scopeType: MediaCacheScopeType;
  scopeId: string;
  attachments: AttachmentItem[];
  settings: Pick<
    SettingsState,
    | 'chatsFolder'
    | 'projectsContextFolder'
    | 'saveChatMediaToHistoryFolder'
    | 'saveProjectMediaToHistoryFolder'
  >;
}): Promise<AttachmentItem[]> {
  if (!input.attachments || input.attachments.length === 0) return input.attachments;
  const saveToHistory = isHistoryMediaMirrorEnabled(input.scopeType, input.settings);
  const customHistoryDir = resolveHistoryMediaBaseDir(input.scopeType, input.settings);
  const tauri = isTauriRuntime();

  const updated: AttachmentItem[] = [];
  for (const att of input.attachments) {
    if (!isBinaryCacheableAttachment(att)) {
      updated.push(att);
      continue;
    }
    const base64 = att.dataBase64 || (att.dataUrl ? extractBase64FromDataUrl(att.dataUrl) : '');
    const dataUrl =
      att.dataUrl ||
      (base64
        ? `data:${att.mimeType || 'application/octet-stream'};base64,${base64}`
        : '');
    if (!base64 || !dataUrl) {
      updated.push(att);
      continue;
    }
    const cacheKey = buildMediaCacheKey(att);
    const enriched: AttachmentItem = {
      ...att,
      mediaCacheKey: cacheKey,
      dataUrl,
    };

    if (tauri) {
      await invokeBackend('save_media_cache_item', {
        scopeType: input.scopeType,
        scopeId: input.scopeId,
        cacheKey,
        dataBase64: base64,
        saveToHistoryFolder: saveToHistory,
        customHistoryDir: customHistoryDir || null,
      }).catch(() => {
        // Fallback to IndexedDB below if disk write fails
      });
    }
    await idbPutRecord({
      key: makeIdbRecordKey(input.scopeType, input.scopeId, cacheKey),
      scopeKey: makeIdbScopeKey(input.scopeType, input.scopeId),
      cacheKey,
      dataUrl,
      updatedAt: Date.now(),
    });
    updated.push(enriched);
  }
  return updated;
}

export async function hydrateMessagesMediaCache(input: {
  scopeType: MediaCacheScopeType;
  scopeId: string;
  messages: MessageItem[];
  settings: Pick<
    SettingsState,
    | 'chatsFolder'
    | 'projectsContextFolder'
    | 'saveChatMediaToHistoryFolder'
    | 'saveProjectMediaToHistoryFolder'
  >;
}): Promise<{ changed: boolean; messages: MessageItem[] }> {
  if (!input.messages || input.messages.length === 0) {
    return { changed: false, messages: input.messages };
  }
  const customHistoryDir = resolveHistoryMediaBaseDir(input.scopeType, input.settings);
  const tauri = isTauriRuntime();
  let anyChanged = false;

  const nextMessages = await Promise.all(
    input.messages.map(async (msg) => {
      if (!msg.attachments || msg.attachments.length === 0) return msg;
      let msgChanged = false;
      const nextAtts = await Promise.all(
        msg.attachments.map(async (att) => {
          if (att.dataUrl || !att.mediaCacheKey) return att;
          let loadedDataUrl: string | null = null;
          let loadedBase64: string | null = null;

          if (tauri) {
            const b64 = await invokeBackend<string | null>('load_media_cache_item', {
              scopeType: input.scopeType,
              scopeId: input.scopeId,
              cacheKey: att.mediaCacheKey,
              customHistoryDir: customHistoryDir || null,
            }).catch(() => null);
            if (b64 && b64.trim()) {
              loadedBase64 = b64.trim();
              const mime = att.mimeType || 'application/octet-stream';
              loadedDataUrl = `data:${mime};base64,${loadedBase64}`;
            }
          }

          if (!loadedDataUrl) {
            const rec = await idbGetRecord(
              makeIdbRecordKey(input.scopeType, input.scopeId, att.mediaCacheKey),
            );
            if (rec?.dataUrl) {
              loadedDataUrl = rec.dataUrl;
              loadedBase64 = extractBase64FromDataUrl(rec.dataUrl);
            }
          }

          if (!loadedDataUrl) return att;
          msgChanged = true;
          anyChanged = true;
          return {
            ...att,
            dataUrl: loadedDataUrl,
            ...(loadedBase64 && !att.skipBinaryForLlm ? { dataBase64: loadedBase64 } : {}),
          };
        }),
      );
      return msgChanged ? { ...msg, attachments: nextAtts } : msg;
    }),
  );

  return { changed: anyChanged, messages: anyChanged ? nextMessages : input.messages };
}

export async function pruneScopeMediaCache(input: {
  scopeType: MediaCacheScopeType;
  scopeId: string;
  keepMessages: MessageItem[];
  settings: Pick<
    SettingsState,
    | 'chatsFolder'
    | 'projectsContextFolder'
    | 'saveChatMediaToHistoryFolder'
    | 'saveProjectMediaToHistoryFolder'
  >;
}): Promise<void> {
  const keepKeys = collectReferencedMediaKeys(input.keepMessages);
  const keepSet = new Set(keepKeys);
  const customHistoryDir = resolveHistoryMediaBaseDir(input.scopeType, input.settings);

  if (isTauriRuntime()) {
    await invokeBackend('prune_scope_media_cache', {
      scopeType: input.scopeType,
      scopeId: input.scopeId,
      keepKeys,
      customHistoryDir: customHistoryDir || null,
    }).catch(() => {});
  }
  await idbDeleteScope(makeIdbScopeKey(input.scopeType, input.scopeId), keepSet);
}

export async function deleteScopeMediaCache(input: {
  scopeType: MediaCacheScopeType;
  scopeId: string;
  settings: Pick<
    SettingsState,
    | 'chatsFolder'
    | 'projectsContextFolder'
    | 'saveChatMediaToHistoryFolder'
    | 'saveProjectMediaToHistoryFolder'
  >;
}): Promise<void> {
  const customHistoryDir = resolveHistoryMediaBaseDir(input.scopeType, input.settings);
  if (isTauriRuntime()) {
    await invokeBackend('delete_scope_media_cache', {
      scopeType: input.scopeType,
      scopeId: input.scopeId,
      customHistoryDir: customHistoryDir || null,
    }).catch(() => {});
  }
  await idbDeleteScope(makeIdbScopeKey(input.scopeType, input.scopeId));
}

export async function copyScopeMediaCache(input: {
  fromScopeType: MediaCacheScopeType;
  fromScopeId: string;
  toScopeType: MediaCacheScopeType;
  toScopeId: string;
  cacheKeys: string[];
  settings: Pick<
    SettingsState,
    | 'chatsFolder'
    | 'projectsContextFolder'
    | 'saveChatMediaToHistoryFolder'
    | 'saveProjectMediaToHistoryFolder'
  >;
}): Promise<void> {
  if (!input.cacheKeys.length) return;
  const fromCustomDir = resolveHistoryMediaBaseDir(input.fromScopeType, input.settings);
  const toCustomDir = resolveHistoryMediaBaseDir(input.toScopeType, input.settings);
  const saveToHistory = isHistoryMediaMirrorEnabled(input.toScopeType, input.settings);

  if (isTauriRuntime()) {
    await invokeBackend('copy_scope_media_cache', {
      fromScopeType: input.fromScopeType,
      fromScopeId: input.fromScopeId,
      toScopeType: input.toScopeType,
      toScopeId: input.toScopeId,
      cacheKeys: input.cacheKeys,
      saveToHistoryFolder: saveToHistory,
      fromCustomHistoryDir: fromCustomDir || null,
      toCustomHistoryDir: toCustomDir || null,
    }).catch(() => {});
  }

  for (const cacheKey of input.cacheKeys) {
    const rec = await idbGetRecord(
      makeIdbRecordKey(input.fromScopeType, input.fromScopeId, cacheKey),
    );
    if (rec?.dataUrl) {
      await idbPutRecord({
        key: makeIdbRecordKey(input.toScopeType, input.toScopeId, cacheKey),
        scopeKey: makeIdbScopeKey(input.toScopeType, input.toScopeId),
        cacheKey,
        dataUrl: rec.dataUrl,
        updatedAt: Date.now(),
      });
    }
  }
}
