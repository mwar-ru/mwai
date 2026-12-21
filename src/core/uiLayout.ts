export type AgentSidePanelTab = 'none' | 'plan' | 'files' | 'terminal' | 'preview';

export interface AgentDesktopPanels {
  plan: boolean;
  files: boolean;
  terminal: boolean;
  preview: boolean;
}

export interface DesktopColumnWidths {
  sidebar: number;
  primaryPanel: number;
  secondaryPanel: number;
}

export const DESKTOP_SIDE_PANEL_MIN_WIDTH = 1280;
export const WIDE_MULTI_COLUMN_MIN_WIDTH = 1520;
export const UI_NAV_STATE_STORAGE_KEY = 'mwai_ui_state_v1';
export const UI_COLUMNS_STORAGE_KEY = 'mwai_ui_columns_v1';

export const DEFAULT_DESKTOP_COLUMN_WIDTHS: DesktopColumnWidths = {
  sidebar: 256,
  primaryPanel: 380,
  secondaryPanel: 380,
};

export interface PersistedUiNavState {
  mode: 'chat' | 'agent';
  activeChatId?: string;
  activeProjectId?: string;
  agentSideTabDesktop?: AgentSidePanelTab;
  agentDesktopPanels?: AgentDesktopPanels;
}

/**
 * Determines whether the viewport is in vertical / narrow layout mode where
 * the Agent side panel (plan / file tree / PTY / preview) must float as an overlay
 * rather than occupying a docked side column.
 */
export function isVerticalLayoutViewport(width: number, height: number): boolean {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return false;
  }
  return width < DESKTOP_SIDE_PANEL_MIN_WIDTH || height > width;
}

/**
 * Determines whether the horizontal desktop window has enough width
 * to comfortably show 4+ side-by-side columns (Sidebar + Feed + Plan/Files + PTY/Preview).
 */
export function isWideMultiColumnViewport(width: number, height: number): boolean {
  if (isVerticalLayoutViewport(width, height)) return false;
  return width >= WIDE_MULTI_COLUMN_MIN_WIDTH;
}

/**
 * Resolves the initial Agent side panel tab on app launch:
 * - In vertical/portrait layout, always start with `'none'` so the user lands
 *   directly on the project's feed rather than a fullscreen file tree.
 * - In full landscape desktop layout, restore the previously open desktop tab
 *   (defaulting to `'files'`).
 */
export function resolveInitialAgentSideTab(
  savedDesktopTab: string | null | undefined,
  isVertical: boolean,
): AgentSidePanelTab {
  if (isVertical) {
    return 'none';
  }
  if (
    savedDesktopTab === 'none' ||
    savedDesktopTab === 'plan' ||
    savedDesktopTab === 'files' ||
    savedDesktopTab === 'terminal' ||
    savedDesktopTab === 'preview'
  ) {
    return savedDesktopTab;
  }
  return 'files';
}

export function resolveInitialDesktopPanels(
  savedPanels?: Partial<AgentDesktopPanels> | null,
  legacyTab?: string | null,
): AgentDesktopPanels {
  if (savedPanels && typeof savedPanels === 'object') {
    return {
      plan: Boolean(savedPanels.plan),
      files: Boolean(savedPanels.files),
      terminal: Boolean(savedPanels.terminal),
      preview: Boolean(savedPanels.preview),
    };
  }
  if (legacyTab === 'none') {
    return { plan: false, files: false, terminal: false, preview: false };
  }
  if (legacyTab === 'plan') {
    return { plan: true, files: false, terminal: false, preview: false };
  }
  if (legacyTab === 'terminal') {
    return { plan: false, files: false, terminal: true, preview: false };
  }
  if (legacyTab === 'preview') {
    return { plan: false, files: false, terminal: false, preview: true };
  }
  return { plan: false, files: true, terminal: false, preview: false };
}

export function getActiveDesktopPanelTabs(
  panels: AgentDesktopPanels,
  allowMultiColumn: boolean,
): Array<Exclude<AgentSidePanelTab, 'none'>> {
  const ordered: Array<Exclude<AgentSidePanelTab, 'none'>> = [];
  if (panels.plan) ordered.push('plan');
  if (panels.files) ordered.push('files');
  if (panels.terminal) ordered.push('terminal');
  if (panels.preview) ordered.push('preview');
  return allowMultiColumn ? ordered : ordered.slice(0, 1);
}

export function clampDesktopColumnWidths(
  draft: Partial<DesktopColumnWidths> | null | undefined,
  viewportWidth = 1680,
): DesktopColumnWidths {
  const sidebarRaw = Number(draft?.sidebar ?? DEFAULT_DESKTOP_COLUMN_WIDTHS.sidebar);
  const primaryRaw = Number(draft?.primaryPanel ?? DEFAULT_DESKTOP_COLUMN_WIDTHS.primaryPanel);
  const secondaryRaw = Number(draft?.secondaryPanel ?? DEFAULT_DESKTOP_COLUMN_WIDTHS.secondaryPanel);

  const maxSidebar = Math.min(420, Math.max(220, Math.round(viewportWidth * 0.28)));
  const maxPanel = Math.min(640, Math.max(300, Math.round(viewportWidth * 0.4)));

  return {
    sidebar: Number.isFinite(sidebarRaw) ? Math.max(196, Math.min(maxSidebar, Math.round(sidebarRaw))) : 256,
    primaryPanel: Number.isFinite(primaryRaw)
      ? Math.max(280, Math.min(maxPanel, Math.round(primaryRaw)))
      : 380,
    secondaryPanel: Number.isFinite(secondaryRaw)
      ? Math.max(280, Math.min(maxPanel, Math.round(secondaryRaw)))
      : 380,
  };
}

export function parsePersistedDesktopColumnWidths(raw: string | null | undefined): DesktopColumnWidths {
  if (!raw) return DEFAULT_DESKTOP_COLUMN_WIDTHS;
  try {
    const parsed = JSON.parse(raw) as Partial<DesktopColumnWidths>;
    return clampDesktopColumnWidths(parsed);
  } catch {
    return DEFAULT_DESKTOP_COLUMN_WIDTHS;
  }
}

export function parsePersistedUiNavState(raw: string | null | undefined): Partial<PersistedUiNavState> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedUiNavState>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Partial<PersistedUiNavState> = {};
    if (parsed.mode === 'chat' || parsed.mode === 'agent') {
      out.mode = parsed.mode;
    }
    if (typeof parsed.activeChatId === 'string' && parsed.activeChatId.trim()) {
      out.activeChatId = parsed.activeChatId;
    }
    if (typeof parsed.activeProjectId === 'string' && parsed.activeProjectId.trim()) {
      out.activeProjectId = parsed.activeProjectId;
    }
    if (
      parsed.agentSideTabDesktop === 'none' ||
      parsed.agentSideTabDesktop === 'plan' ||
      parsed.agentSideTabDesktop === 'files' ||
      parsed.agentSideTabDesktop === 'terminal' ||
      parsed.agentSideTabDesktop === 'preview'
    ) {
      out.agentSideTabDesktop = parsed.agentSideTabDesktop;
    }
    if (parsed.agentDesktopPanels && typeof parsed.agentDesktopPanels === 'object') {
      out.agentDesktopPanels = resolveInitialDesktopPanels(parsed.agentDesktopPanels);
    }
    return out;
  } catch {
    return {};
  }
}
