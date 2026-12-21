export type AgentSidePanelTab = 'none' | 'plan' | 'files' | 'terminal' | 'preview';

export interface AgentDesktopPanels {
  plan: boolean;
  files: boolean;
  terminal: boolean;
  preview: boolean;
}

export interface DesktopColumnWidths {
  sidebar: number;
  plan: number;
  files: number;
  terminal: number;
  preview: number;
}

export type ResizableColumnKey = keyof DesktopColumnWidths;

export const DESKTOP_SIDE_PANEL_MIN_WIDTH = 1280;
export const WIDE_MULTI_COLUMN_MIN_WIDTH = 1520;
export const UI_NAV_STATE_STORAGE_KEY = 'mwai_ui_state_v1';
export const UI_COLUMNS_STORAGE_KEY = 'mwai_ui_columns_v2';
export const MAX_COMBINED_SIDE_WIDTH_RATIO = 0.8;
export const MIN_CENTER_FEED_WIDTH_PX = 280;

export const DEFAULT_DESKTOP_COLUMN_WIDTHS: DesktopColumnWidths = {
  sidebar: 248,
  plan: 320,
  files: 300,
  terminal: 360,
  preview: 400,
};

export type AgentPanelKey = Exclude<AgentSidePanelTab, 'none'>;

export const DEFAULT_AGENT_PANEL_ORDER: AgentPanelKey[] = ['plan', 'files', 'terminal', 'preview'];

export interface PersistedUiNavState {
  mode: 'chat' | 'agent';
  activeChatId?: string;
  activeProjectId?: string;
  agentSideTabDesktop?: AgentSidePanelTab;
  agentDesktopPanels?: AgentDesktopPanels;
  agentPanelOrder?: AgentPanelKey[];
}

export function sanitizeAgentPanelOrder(raw: unknown): AgentPanelKey[] {
  const seen = new Set<AgentPanelKey>();
  const out: AgentPanelKey[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (
        (item === 'plan' || item === 'files' || item === 'terminal' || item === 'preview') &&
        !seen.has(item)
      ) {
        seen.add(item);
        out.push(item);
      }
    }
  }
  for (const fallback of DEFAULT_AGENT_PANEL_ORDER) {
    if (!seen.has(fallback)) out.push(fallback);
  }
  return out;
}

export function reorderAgentPanelOrder(
  order: AgentPanelKey[],
  dragged: AgentPanelKey,
  target: AgentPanelKey,
): AgentPanelKey[] {
  if (dragged === target) return sanitizeAgentPanelOrder(order);
  const current = sanitizeAgentPanelOrder(order);
  const fromIdx = current.indexOf(dragged);
  const toIdx = current.indexOf(target);
  if (fromIdx === -1 || toIdx === -1) return current;
  const next = [...current];
  next.splice(fromIdx, 1);
  next.splice(toIdx, 0, dragged);
  return next;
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
  panelOrder: AgentPanelKey[] = DEFAULT_AGENT_PANEL_ORDER,
): AgentPanelKey[] {
  const safeOrder = sanitizeAgentPanelOrder(panelOrder);
  const ordered = safeOrder.filter((key) => panels[key]);
  return allowMultiColumn ? ordered : ordered.slice(0, 1);
}

export function clampDesktopColumnWidths(
  draft: Partial<DesktopColumnWidths> | null | undefined,
  viewportWidth = 1680,
  activeColumn?: ResizableColumnKey,
  openRightTabs?: Array<Exclude<AgentSidePanelTab, 'none'>>,
): DesktopColumnWidths {
  const safeVw = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1680;
  const maxSidebar = Math.min(440, Math.max(200, Math.round(safeVw * 0.28)));
  const maxSinglePanel = Math.max(280, Math.round(safeVw * 0.62));
  const minSidebar = 196;
  const minPanel = 220;

  const sanitize = (raw: unknown, fallback: number, min: number, max: number) => {
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
  };

  const next: DesktopColumnWidths = {
    sidebar: sanitize(draft?.sidebar, DEFAULT_DESKTOP_COLUMN_WIDTHS.sidebar, minSidebar, maxSidebar),
    plan: sanitize(draft?.plan, DEFAULT_DESKTOP_COLUMN_WIDTHS.plan, minPanel, maxSinglePanel),
    files: sanitize(draft?.files, DEFAULT_DESKTOP_COLUMN_WIDTHS.files, minPanel, maxSinglePanel),
    terminal: sanitize(draft?.terminal, DEFAULT_DESKTOP_COLUMN_WIDTHS.terminal, minPanel, maxSinglePanel),
    preview: sanitize(draft?.preview, DEFAULT_DESKTOP_COLUMN_WIDTHS.preview, minPanel, maxSinglePanel),
  };

  if (openRightTabs && openRightTabs.length > 0) {
    // Allow all side columns (sidebar + open right panels) combined up to 80% of viewport width
    // while keeping at least 20% (or MIN_CENTER_FEED_WIDTH_PX on smaller screens) for the main feed.
    const maxCombinedBudget = Math.max(
      minSidebar + minPanel * openRightTabs.length,
      Math.min(
        Math.round(safeVw * MAX_COMBINED_SIDE_WIDTH_RATIO),
        safeVw - MIN_CENTER_FEED_WIDTH_PX,
      ),
    );
    const activeKeys: ResizableColumnKey[] = ['sidebar', ...openRightTabs];
    const totalUsed = () => activeKeys.reduce((sum, key) => sum + next[key], 0);
    const overflow = totalUsed() - maxCombinedBudget;

    if (overflow > 0) {
      if (activeColumn && activeKeys.includes(activeColumn)) {
        // Clamp ONLY the column currently being dragged so other columns never jump/scale unexpectedly.
        const minForActive = activeColumn === 'sidebar' ? minSidebar : minPanel;
        const otherSum = totalUsed() - next[activeColumn];
        next[activeColumn] = Math.max(minForActive, Math.min(next[activeColumn], maxCombinedBudget - otherSum));
      } else {
        // If viewport itself shrank, proportionally trim only the excess across open panels.
        let remaining = overflow;
        const order: ResizableColumnKey[] = [...openRightTabs].reverse();
        order.push('sidebar');
        for (const key of order) {
          if (remaining <= 0) break;
          const minForKey = key === 'sidebar' ? minSidebar : minPanel;
          const canTrim = Math.max(0, next[key] - minForKey);
          const trim = Math.min(canTrim, remaining);
          next[key] -= trim;
          remaining -= trim;
        }
      }
    }
  }

  return next;
}

export function parsePersistedDesktopColumnWidths(raw: string | null | undefined): DesktopColumnWidths {
  if (!raw) return DEFAULT_DESKTOP_COLUMN_WIDTHS;
  try {
    const parsed = JSON.parse(raw) as Partial<DesktopColumnWidths> & {
      primaryPanel?: number;
      secondaryPanel?: number;
    };
    return clampDesktopColumnWidths({
      sidebar: parsed.sidebar,
      plan: parsed.plan ?? parsed.primaryPanel,
      files: parsed.files ?? parsed.primaryPanel,
      terminal: parsed.terminal ?? parsed.secondaryPanel,
      preview: parsed.preview ?? parsed.secondaryPanel,
    });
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
    if (Array.isArray(parsed.agentPanelOrder)) {
      out.agentPanelOrder = sanitizeAgentPanelOrder(parsed.agentPanelOrder);
    }
    return out;
  } catch {
    return {};
  }
}
