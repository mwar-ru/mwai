import type { SyncBackupMeta } from '../api/dialogs';
import type { PortableSettingsPayload } from '../core/settingsSync';
import type { SettingsSyncHistoryEntry } from '../types/mwai';

export const PREVIEW_SYNC_DEMO_FILE_PATH = 'OneDrive/mwai/mwai-settings.json';
export const PREVIEW_SYNC_DEMO_SEEDED_KEY = 'mwai_preview_sync_demo_seeded_v1';

export interface PreviewSyncDemoSeed {
  filePath: string;
  activePayload: PortableSettingsPayload;
  activeJson: string;
  syncedAt: string;
  history: SettingsSyncHistoryEntry[];
  backups: Array<{ meta: SyncBackupMeta; content: string }>;
}

export interface PreviewSyncSeedCollections {
  providers: PortableSettingsPayload['providers'];
  mcpServers: PortableSettingsPayload['mcpServers'];
  slashCommands: PortableSettingsPayload['slashCommands'];
  selfLearningRules: PortableSettingsPayload['selfLearningRules'];
}

/**
 * Generates realistic multi-device shared config metadata and .backups snapshots
 * for web preview only (never used inside the Tauri desktop/Android runtime).
 */
export function buildPreviewSyncDemoSeed(
  currentAppVersion: string,
  collections: PreviewSyncSeedCollections,
  now: Date = new Date(),
): PreviewSyncDemoSeed {
  const minutesAgo = (m: number) => new Date(now.getTime() - m * 60 * 1000).toISOString();
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600 * 1000).toISOString();

  const atCurrent = minutesAgo(14);
  const atV064 = hoursAgo(3);
  const atV063 = hoursAgo(27);
  const atV062 = hoursAgo(54);

  const history: SettingsSyncHistoryEntry[] = [
    {
      id: 'preview-sync-1',
      timestamp: atCurrent,
      deviceName: 'WORKSTATION-HOME',
      platform: 'windows',
      changes: [
        `Обновление индикатора версии конфига в шапке (v${currentAppVersion})`,
        'Синхронизация общей истории проектов',
      ],
    },
    {
      id: 'preview-sync-2',
      timestamp: atV064,
      deviceName: 'NOTEBOOK-LINUX',
      platform: 'linux',
      changes: [
        'Ссылки Watch/CI и архив компактификации (v0.6.4)',
        'Локальные алиасы путей Linux',
      ],
    },
    {
      id: 'preview-sync-3',
      timestamp: atV063,
      deviceName: 'PIXEL-9-PRO',
      platform: 'android',
      changes: [
        'Мультидевайсные уведомления Telegram',
        'Изоляция локального Watch',
      ],
    },
  ];

  const activePayload: PortableSettingsPayload = {
    format: 'mwai-settings-v2',
    exportedAt: atCurrent,
    appVersion: currentAppVersion,
    sourcePlatform: 'windows',
    exportedByDevice: 'WORKSTATION-HOME',
    changeHistory: history,
    settings: {},
    providers: collections.providers,
    mcpServers: collections.mcpServers,
    slashCommands: collections.slashCommands,
    selfLearningRules: collections.selfLearningRules,
  };

  const makeBackup = (opts: {
    fileName: string;
    appVersion: string;
    savedAt: string;
    deviceName: string;
    platform: 'windows' | 'linux' | 'android';
    summary: string;
    historySlice: SettingsSyncHistoryEntry[];
  }): { meta: SyncBackupMeta; content: string } => {
    const payload: PortableSettingsPayload = {
      format: 'mwai-settings-v2',
      exportedAt: opts.savedAt,
      appVersion: opts.appVersion,
      sourcePlatform: opts.platform,
      exportedByDevice: opts.deviceName,
      changeHistory: opts.historySlice,
      settings: {},
      providers: collections.providers,
      mcpServers: collections.mcpServers,
      slashCommands: collections.slashCommands,
      selfLearningRules: collections.selfLearningRules,
    };
    const content = JSON.stringify(payload, null, 2);
    return {
      meta: {
        path: `OneDrive/mwai/.backups/${opts.fileName}`,
        file_name: opts.fileName,
        saved_at: opts.savedAt,
        device_name: opts.deviceName,
        platform: opts.platform,
        size_bytes: content.length + 14800,
        summary: opts.summary,
      },
      content,
    };
  };

  const backups: Array<{ meta: SyncBackupMeta; content: string }> = [
    makeBackup({
      fileName: 'mwai-settings-v0.6.4-notebook-linux.json',
      appVersion: '0.6.4',
      savedAt: atV064,
      deviceName: 'NOTEBOOK-LINUX',
      platform: 'linux',
      summary: 'v0.6.4 · Ссылки Watch/CI, защита от перезаписи и архив компактификации',
      historySlice: history.slice(1),
    }),
    makeBackup({
      fileName: 'mwai-settings-v0.6.3-workstation-home.json',
      appVersion: '0.6.3',
      savedAt: atV063,
      deviceName: 'WORKSTATION-HOME',
      platform: 'windows',
      summary: 'v0.6.3 · Мультидевайсный Telegram и локальная изоляция Watch',
      historySlice: history.slice(2),
    }),
    makeBackup({
      fileName: 'mwai-settings-v0.6.2-pixel-9-pro.json',
      appVersion: '0.6.2',
      savedAt: atV062,
      deviceName: 'PIXEL-9-PRO',
      platform: 'android',
      summary: 'v0.6.2 · Межпроектный доступ только для чтения',
      historySlice: [],
    }),
  ];

  return {
    filePath: PREVIEW_SYNC_DEMO_FILE_PATH,
    activePayload,
    activeJson: JSON.stringify(activePayload, null, 2),
    syncedAt: atCurrent,
    history,
    backups,
  };
}
