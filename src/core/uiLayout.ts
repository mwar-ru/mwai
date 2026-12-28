import {
  sanitizeLayoutPresetsByTier,
  sanitizeSplitTree,
  type LayoutPresetsByTier,
  type SplitLayoutNode,
} from './splitLayout';
import {
  sanitizePaneDisplayPrefsMap,
  type PaneDisplayPrefsMap,
} from './paneDisplayPrefs';

export type AgentSidePanelTab = 'none' | 'plan' | 'files' | 'terminal' | 'preview' | 'git';

export interface AgentDesktopPanels {
  plan: boolean;
  files: boolean;
  terminal: boolean;
  preview: boolean;
  git?: boolean;
}

export interface DesktopColumnWidths {
  sidebar: number;
  plan: number;
  files: number;
  terminal: number;
  preview: number;
  git: number;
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
  git: 360,
};

export type AgentPanelKey = Exclude<AgentSidePanelTab, 'none'>;

export const DEFAULT_AGENT_PANEL_ORDER: AgentPanelKey[] = ['plan', 'files', 'terminal', 'preview', 'git'];

export type GridRowCount = 1 | 2 | 3;

export type FilesPanelLayoutMode = 'auto' | 'horizontal' | 'vertical' | 'tree' | 'preview';

export interface PersistedUiNavState {
  mode: 'chat' | 'agent';
  activeChatId?: string;
  activeProjectId?: string;
  agentSideTabDesktop?: AgentSidePanelTab;
  agentDesktopPanels?: AgentDesktopPanels;
  agentPanelOrder?: AgentPanelKey[];
  preferGrid2x2?: boolean;
  gridRowCount?: GridRowCount;
  gridPanelRows?: Partial<Record<AgentPanelKey, number>>;
  gridRowRatios?: number[];
  grid2x2ColRatio?: number;
  grid2x2RowRatio?: number;
  grid2x2ExpandedPanel?: AgentPanelKey | null;
  filesPanelLayoutMode?: FilesPanelLayoutMode;
  filesPanelSplitRatio?: number;
  paneDisplayPrefs?: PaneDisplayPrefsMap;
  workspaceSplitTree?: SplitLayoutNode;
  layoutPresetsByTier?: LayoutPresetsByTier;
}

export const DEFAULT_FILES_SPLIT_RATIO = 0.42;
export const MIN_FILES_SPLIT_RATIO = 0.18;
export const MAX_FILES_SPLIT_RATIO = 0.82;

export function clampFilesSplitRatio(value: unknown, fallback = DEFAULT_FILES_SPLIT_RATIO): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(MIN_FILES_SPLIT_RATIO, Math.min(MAX_FILES_SPLIT_RATIO, Math.round(n * 1000) / 1000));
}

export const DEFAULT_GRID2X2_RATIO = 0.5;
export const MIN_GRID2X2_RATIO = 0.2;
export const MAX_GRID2X2_RATIO = 0.8;

export function clampGrid2x2Ratio(value: unknown, fallback = DEFAULT_GRID2X2_RATIO): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(MIN_GRID2X2_RATIO, Math.min(MAX_GRID2X2_RATIO, Math.round(n * 1000) / 1000));
}

export interface Grid2x2CellPlacement {
  panel: AgentPanelKey;
  gridColumn: string;
  gridRow: string;
  canExpand: boolean;
  isExpanded: boolean;
  expandDirection?: 'vertical' | 'horizontal';
}

export interface Grid2x2Geometry {
  cells: Grid2x2CellPlacement[];
  showColSplitter: boolean;
  colSplitterRow: string;
  showRowSplitter: boolean;
  rowSplitterCol: string;
  showCenterHandle: boolean;
  activeExpandedPanel: AgentPanelKey | null;
}

/**
 * Computes exact CSS Grid (3x3 tracks: [col1] [col-splitter] [col2] x [row1] [row-splitter] [row2])
 * placements for 2, 3, or 4 visible panels in 2x2 mode so freed space is always claimed cleanly:
 * - 2 panels: stacked full-width rows separated by the draggable horizontal splitter.
 * - 3 panels: TL, TR, BL with BR vacant — the two adjacent neighbors (TR vertical, BL horizontal)
 *   can claim BR; whichever neighbor is chosen expands seamlessly and the dividers adapt.
 * - 4 panels: classic 2x2 quadrants with draggable vertical, horizontal, and center handles.
 */
export function resolveGrid2x2Geometry(
  visibleTabs: AgentPanelKey[],
  preferredExpandedPanel?: AgentPanelKey | null,
): Grid2x2Geometry {
  const tabs = visibleTabs.slice(0, 4);
  if (tabs.length <= 1) {
    return {
      cells: tabs.map((panel) => ({
        panel,
        gridColumn: '1 / 4',
        gridRow: '1 / 4',
        canExpand: false,
        isExpanded: true,
      })),
      showColSplitter: false,
      colSplitterRow: '1 / 4',
      showRowSplitter: false,
      rowSplitterCol: '1 / 4',
      showCenterHandle: false,
      activeExpandedPanel: tabs[0] ?? null,
    };
  }

  if (tabs.length === 2) {
    const [p0, p1] = tabs;
    return {
      cells: [
        {
          panel: p0,
          gridColumn: '1 / 4',
          gridRow: '1 / 2',
          canExpand: false,
          isExpanded: true,
          expandDirection: 'horizontal',
        },
        {
          panel: p1,
          gridColumn: '1 / 4',
          gridRow: '3 / 4',
          canExpand: false,
          isExpanded: true,
          expandDirection: 'horizontal',
        },
      ],
      showColSplitter: false,
      colSplitterRow: '1 / 4',
      showRowSplitter: true,
      rowSplitterCol: '1 / 4',
      showCenterHandle: false,
      activeExpandedPanel: null,
    };
  }

  if (tabs.length === 3) {
    const [p0, p1, p2] = tabs;
    // Empty slot is bottom-right; its two adjacent neighbors are p1 (top-right, expands vertically)
    // and p2 (bottom-left, expands horizontally).
    const expandTopRight = preferredExpandedPanel === p1;
    const activeExpanded = expandTopRight ? p1 : p2;
    if (expandTopRight) {
      return {
        cells: [
          { panel: p0, gridColumn: '1 / 2', gridRow: '1 / 2', canExpand: false, isExpanded: false },
          {
            panel: p1,
            gridColumn: '3 / 4',
            gridRow: '1 / 4',
            canExpand: true,
            isExpanded: true,
            expandDirection: 'vertical',
          },
          {
            panel: p2,
            gridColumn: '1 / 2',
            gridRow: '3 / 4',
            canExpand: true,
            isExpanded: false,
            expandDirection: 'horizontal',
          },
        ],
        showColSplitter: true,
        colSplitterRow: '1 / 4',
        showRowSplitter: true,
        rowSplitterCol: '1 / 2',
        showCenterHandle: false,
        activeExpandedPanel: activeExpanded,
      };
    }

    return {
      cells: [
        { panel: p0, gridColumn: '1 / 2', gridRow: '1 / 2', canExpand: false, isExpanded: false },
        {
          panel: p1,
          gridColumn: '3 / 4',
          gridRow: '1 / 2',
          canExpand: true,
          isExpanded: false,
          expandDirection: 'vertical',
        },
        {
          panel: p2,
          gridColumn: '1 / 4',
          gridRow: '3 / 4',
          canExpand: true,
          isExpanded: true,
          expandDirection: 'horizontal',
        },
      ],
      showColSplitter: true,
      colSplitterRow: '1 / 2',
      showRowSplitter: true,
      rowSplitterCol: '1 / 4',
      showCenterHandle: false,
      activeExpandedPanel: activeExpanded,
    };
  }

  const [p0, p1, p2, p3] = tabs;
  return {
    cells: [
      { panel: p0, gridColumn: '1 / 2', gridRow: '1 / 2', canExpand: false, isExpanded: false },
      { panel: p1, gridColumn: '3 / 4', gridRow: '1 / 2', canExpand: false, isExpanded: false },
      { panel: p2, gridColumn: '1 / 2', gridRow: '3 / 4', canExpand: false, isExpanded: false },
      { panel: p3, gridColumn: '3 / 4', gridRow: '3 / 4', canExpand: false, isExpanded: false },
    ],
    showColSplitter: true,
    colSplitterRow: '1 / 4',
    showRowSplitter: true,
    rowSplitterCol: '1 / 4',
    showCenterHandle: true,
    activeExpandedPanel: null,
  };
}

export function sanitizeAgentPanelOrder(raw: unknown): AgentPanelKey[] {
  const seen = new Set<AgentPanelKey>();
  const out: AgentPanelKey[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (
        (item === 'plan' || item === 'files' || item === 'terminal' || item === 'preview' || item === 'git') &&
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

export function moveAgentPanelDirection(
  order: AgentPanelKey[],
  visibleTabs: AgentPanelKey[],
  panel: AgentPanelKey,
  direction: 'prev' | 'next',
): AgentPanelKey[] {
  const idx = visibleTabs.indexOf(panel);
  if (idx === -1) return sanitizeAgentPanelOrder(order);
  const neighborIdx = direction === 'prev' ? idx - 1 : idx + 1;
  if (neighborIdx < 0 || neighborIdx >= visibleTabs.length) {
    return sanitizeAgentPanelOrder(order);
  }
  return reorderAgentPanelOrder(order, panel, visibleTabs[neighborIdx]);
}

export interface MultiRowGridRow {
  rowIndex: number;
  panels: AgentPanelKey[];
}

export function sanitizeGridRowCount(raw: unknown, fallback: GridRowCount = 1): GridRowCount {
  if (raw === 1 || raw === 2 || raw === 3) return raw;
  const n = Number(raw);
  if (n === 1 || n === 2 || n === 3) return n;
  return fallback;
}

export function getDefaultRowForPanelIndex(
  index: number,
  total: number,
  rowCount: GridRowCount,
): number {
  if (rowCount <= 1 || total <= 1) return 0;
  return Math.max(0, Math.min(rowCount - 1, Math.floor((index * rowCount) / total)));
}

export function resolveMultiRowGridRows(
  visibleTabs: AgentPanelKey[],
  rowCount: GridRowCount,
  panelRows?: Partial<Record<AgentPanelKey, number>>,
): MultiRowGridRow[] {
  const safeRowCount = sanitizeGridRowCount(rowCount, 2);
  const tabs = visibleTabs.slice(0, 4);
  if (tabs.length === 0) return [];
  if (safeRowCount === 1) {
    return [{ rowIndex: 0, panels: tabs }];
  }
  const buckets = new Map<number, AgentPanelKey[]>();
  tabs.forEach((panel, idx) => {
    const rawAssigned = panelRows?.[panel];
    const rowIdx =
      typeof rawAssigned === 'number' && Number.isInteger(rawAssigned) && rawAssigned >= 0
        ? Math.min(safeRowCount - 1, rawAssigned)
        : getDefaultRowForPanelIndex(idx, tabs.length, safeRowCount);
    const list = buckets.get(rowIdx) ?? [];
    list.push(panel);
    buckets.set(rowIdx, list);
  });
  return Array.from(buckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([rowIndex, panels]) => ({ rowIndex, panels }));
}

export function movePanelBetweenGridRows(
  panelRows: Partial<Record<AgentPanelKey, number>> | undefined,
  visibleTabs: AgentPanelKey[],
  rowCount: GridRowCount,
  panel: AgentPanelKey,
  direction: 'up' | 'down',
): Partial<Record<AgentPanelKey, number>> {
  const safeRowCount = sanitizeGridRowCount(rowCount, 2);
  const materialized: Partial<Record<AgentPanelKey, number>> = { ...(panelRows ?? {}) };
  const tabs = visibleTabs.slice(0, 4);
  tabs.forEach((p, idx) => {
    const cur = materialized[p];
    materialized[p] =
      typeof cur === 'number' && Number.isInteger(cur) && cur >= 0
        ? Math.min(safeRowCount - 1, cur)
        : getDefaultRowForPanelIndex(idx, tabs.length, safeRowCount);
  });
  const currentRow = materialized[panel] ?? 0;
  const targetRow =
    direction === 'up'
      ? Math.max(0, currentRow - 1)
      : Math.min(safeRowCount - 1, currentRow + 1);
  materialized[panel] = targetRow;
  return materialized;
}

export function clampGridRowRatios(raw: unknown, rowCount: number): number[] {
  const n = Math.max(1, Math.min(3, Math.round(rowCount)));
  if (n === 1) return [1];
  const arr = Array.isArray(raw)
    ? raw.map((v) => Number(v)).filter((v) => Number.isFinite(v) && v > 0)
    : [];
  if (arr.length === n) {
    const sum = arr.reduce((a, b) => a + b, 0);
    if (sum > 0) {
      return arr.map((v) => Math.max(0.16, Math.round((v / sum) * 1000) / 1000));
    }
  }
  const eq = Math.round((1 / n) * 1000) / 1000;
  return Array.from({ length: n }, () => eq);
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
    savedDesktopTab === 'preview' ||
    savedDesktopTab === 'git'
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
      git: Boolean(savedPanels.git),
    };
  }
  if (legacyTab === 'none') {
    return { plan: false, files: false, terminal: false, preview: false, git: false };
  }
  if (legacyTab === 'plan') {
    return { plan: true, files: false, terminal: false, preview: false, git: false };
  }
  if (legacyTab === 'terminal') {
    return { plan: false, files: false, terminal: true, preview: false, git: false };
  }
  if (legacyTab === 'preview') {
    return { plan: false, files: false, terminal: false, preview: true, git: false };
  }
  if (legacyTab === 'git') {
    return { plan: false, files: false, terminal: false, preview: false, git: true };
  }
  return { plan: false, files: true, terminal: false, preview: false, git: false };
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

export const MIN_SIDEBAR_WIDTH_PX = 196;

/**
 * Clamps the left desktop sidebar width using the exact same principle as right panels:
 * always allow shrinking down to `MIN_SIDEBAR_WIDTH_PX` and expanding freely until
 * the chat/workspace area reaches its minimum usable width threshold.
 */
export function clampSidebarWidthForWorkspace(
  desiredWidth: number,
  viewportWidth: number,
  minWorkspaceWidthPx = 380,
): number {
  const safeVw = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1680;
  const safeMinWorkspace =
    Number.isFinite(minWorkspaceWidthPx) && minWorkspaceWidthPx > 0 ? minWorkspaceWidthPx : 380;
  const maxSidebar = Math.max(MIN_SIDEBAR_WIDTH_PX, Math.round(safeVw - safeMinWorkspace));
  const safeDesired = Number.isFinite(desiredWidth) ? Math.round(desiredWidth) : DEFAULT_DESKTOP_COLUMN_WIDTHS.sidebar;
  return Math.max(MIN_SIDEBAR_WIDTH_PX, Math.min(maxSidebar, safeDesired));
}

export function clampDesktopColumnWidths(
  draft: Partial<DesktopColumnWidths> | null | undefined,
  viewportWidth = 1680,
  activeColumn?: ResizableColumnKey,
  openRightTabs?: Array<Exclude<AgentSidePanelTab, 'none'>>,
): DesktopColumnWidths {
  const safeVw = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1680;
  const maxSinglePanel = Math.max(280, Math.round(safeVw * 0.62));
  const minSidebar = MIN_SIDEBAR_WIDTH_PX;
  const minPanel = 220;
  const maxSidebar =
    activeColumn === 'sidebar'
      ? Math.max(minSidebar, Math.round(safeVw - 380))
      : Math.min(520, Math.max(minSidebar, Math.round(safeVw * 0.4)));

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
    git: sanitize(draft?.git, DEFAULT_DESKTOP_COLUMN_WIDTHS.git ?? 360, minPanel, maxSinglePanel),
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

export type ViewportLayoutTier = 'compact' | 'desktop' | 'wide' | 'ultrawide';
export type DesktopLayoutTier = Exclude<ViewportLayoutTier, 'compact'>;
export type ColumnWidthProfiles = Partial<Record<DesktopLayoutTier, DesktopColumnWidths>>;

export const UI_COLUMNS_PROFILES_STORAGE_KEY = 'mwai_ui_columns_profiles_v3';
export const ULTRAWIDE_MIN_WIDTH = 2400;
export const MIN_HEALTHY_FEED_WIDTH_PX = 460;
export const MIN_MULTI_COLUMN_PANEL_WIDTH_PX = 264;
export const MIN_GRID_TOTAL_WIDTH_PX = 460;

export const DEFAULT_COLUMN_WIDTHS_BY_TIER: Record<DesktopLayoutTier, DesktopColumnWidths> = {
  desktop: {
    sidebar: 228,
    plan: 290,
    files: 280,
    terminal: 320,
    preview: 340,
    git: 320,
  },
  wide: {
    sidebar: 248,
    plan: 320,
    files: 300,
    terminal: 360,
    preview: 400,
    git: 360,
  },
  ultrawide: {
    sidebar: 280,
    plan: 400,
    files: 380,
    terminal: 480,
    preview: 520,
    git: 460,
  },
};

export function getViewportLayoutTier(width: number, height: number): ViewportLayoutTier {
  if (isVerticalLayoutViewport(width, height)) return 'compact';
  if (width >= ULTRAWIDE_MIN_WIDTH) return 'ultrawide';
  if (width >= 1600) return 'wide';
  return 'desktop';
}

export function getWidthsForTier(
  profiles: ColumnWidthProfiles,
  tier: DesktopLayoutTier,
  viewportWidth: number,
  openRightTabs?: AgentPanelKey[],
): DesktopColumnWidths {
  const saved = profiles[tier];
  const base = saved ?? DEFAULT_COLUMN_WIDTHS_BY_TIER[tier];
  return clampDesktopColumnWidths(base, viewportWidth, undefined, openRightTabs);
}

export function parsePersistedColumnWidthProfiles(
  profilesRaw: string | null | undefined,
  legacyRaw?: string | null,
  initialTier: DesktopLayoutTier = 'wide',
): ColumnWidthProfiles {
  const out: ColumnWidthProfiles = {};
  if (profilesRaw) {
    try {
      const parsed = JSON.parse(profilesRaw) as Record<string, Partial<DesktopColumnWidths>>;
      for (const tier of ['desktop', 'wide', 'ultrawide'] as const) {
        if (parsed && parsed[tier] && typeof parsed[tier] === 'object') {
          const refWidth = tier === 'ultrawide' ? 2800 : tier === 'wide' ? 1920 : 1440;
          out[tier] = clampDesktopColumnWidths(parsed[tier], refWidth);
        }
      }
    } catch {
      // Ignore corrupt profiles JSON
    }
  }
  if (!out[initialTier] && legacyRaw) {
    const refWidth = initialTier === 'ultrawide' ? 2800 : initialTier === 'wide' ? 1920 : 1440;
    const migrated = parsePersistedDesktopColumnWidths(legacyRaw);
    out[initialTier] = clampDesktopColumnWidths(migrated, refWidth);
  }
  return out;
}

export interface AgentPanelLayoutResolution {
  mode: 'overlay' | 'columns' | 'grid2x2' | 'single' | 'hidden';
  tier: ViewportLayoutTier;
  sidebarWidthPx: number;
  visibleTabs: AgentPanelKey[];
  hiddenTabs: AgentPanelKey[];
  panelWidths: Partial<Record<AgentPanelKey, number>>;
  gridWidthPx?: number;
  gridCols?: 1 | 2;
  canToggleGrid2x2: boolean;
  grid2x2Forced: boolean;
}

/**
 * Computes a guaranteed-readable desktop layout across hot resizes (e.g. 32:9 -> laptop):
 * - Never crushes the main chat/agent feed below MIN_HEALTHY_FEED_WIDTH_PX (when possible).
 * - Uses full side-by-side columns when all open panels have at least MIN_MULTI_COLUMN_PANEL_WIDTH_PX
 *   (unless the user manually prefers 2x2 grid).
 * - Automatically forces 2-4 open panels into a compact 2x2 cell grid when columns would be cramped.
 * - Falls back to a single panel or hides panels cleanly on very narrow desktop windows.
 */
export function resolveAgentPanelLayout(params: {
  viewportWidth: number;
  viewportHeight: number;
  openTabs: AgentPanelKey[];
  widths: DesktopColumnWidths;
  preferGrid2x2?: boolean;
}): AgentPanelLayoutResolution {
  const { viewportWidth, viewportHeight, openTabs, widths, preferGrid2x2 = false } = params;
  const safeVw = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1440;
  const tier = getViewportLayoutTier(safeVw, viewportHeight);

  if (tier === 'compact') {
    return {
      mode: 'overlay',
      tier,
      sidebarWidthPx: 0,
      visibleTabs: [],
      hiddenTabs: openTabs,
      panelWidths: {},
      canToggleGrid2x2: false,
      grid2x2Forced: false,
    };
  }

  const minSidebar = 196;
  const minSinglePanel = 220;
  const minColPanel =
    openTabs.length >= 2 ? MIN_MULTI_COLUMN_PANEL_WIDTH_PX : minSinglePanel;
  const sidebarWidthPx = Math.max(
    minSidebar,
    Math.min(widths.sidebar, Math.min(440, Math.round(safeVw * 0.25))),
  );

  if (openTabs.length === 0) {
    return {
      mode: 'columns',
      tier,
      sidebarWidthPx,
      visibleTabs: [],
      hiddenTabs: [],
      panelWidths: {},
      canToggleGrid2x2: false,
      grid2x2Forced: false,
    };
  }

  const maxRightBudget = Math.max(0, safeVw - sidebarWidthPx - MIN_HEALTHY_FEED_WIDTH_PX);
  const clampedColWidths = clampDesktopColumnWidths(
    { ...widths, sidebar: sidebarWidthPx },
    safeVw,
    undefined,
    openTabs,
  );
  const sumMinNeeded = openTabs.length * minColPanel + Math.max(0, openTabs.length - 1) * 8;
  const columnsCanFit = sumMinNeeded <= maxRightBudget;
  const gridCanFit = openTabs.length >= 2 && maxRightBudget >= MIN_GRID_TOTAL_WIDTH_PX;

  const buildGridResolution = (forced: boolean): AgentPanelLayoutResolution => {
    const preferredGrid = Math.max(
      MIN_GRID_TOTAL_WIDTH_PX,
      Math.round(openTabs.reduce((s, t) => s + widths[t], 0) / 2),
    );
    const gridWidthPx = Math.max(
      MIN_GRID_TOTAL_WIDTH_PX,
      Math.min(preferredGrid, maxRightBudget, Math.round(safeVw * 0.56)),
    );
    return {
      mode: 'grid2x2',
      tier,
      sidebarWidthPx,
      visibleTabs: openTabs.slice(0, 4),
      hiddenTabs: openTabs.slice(4),
      panelWidths: {},
      gridWidthPx,
      gridCols: 2,
      canToggleGrid2x2: !forced,
      grid2x2Forced: forced,
    };
  };

  // 1. User manually chose 2x2 grid on a window wide enough for columns
  if (columnsCanFit && gridCanFit && preferGrid2x2) {
    return buildGridResolution(false);
  }

  // 2. Full side-by-side columns fit while keeping a healthy feed and roomy columns
  if (columnsCanFit) {
    const panelWidths: Partial<Record<AgentPanelKey, number>> = {};
    let used = 0;
    const order = openTabs.map((t) => ({
      key: t,
      val: Math.max(minColPanel, clampedColWidths[t]),
    }));
    for (const item of order) used += item.val;
    let excess = used - maxRightBudget;
    if (excess > 0) {
      for (let i = order.length - 1; i >= 0 && excess > 0; i--) {
        const canTrim = Math.max(0, order[i].val - minColPanel);
        const trim = Math.min(canTrim, excess);
        order[i].val -= trim;
        excess -= trim;
      }
    }
    for (const item of order) panelWidths[item.key] = item.val;
    return {
      mode: openTabs.length === 1 ? 'single' : 'columns',
      tier,
      sidebarWidthPx: Math.min(
        sidebarWidthPx,
        safeVw - MIN_HEALTHY_FEED_WIDTH_PX - order.reduce((s, o) => s + o.val, 0),
      ),
      visibleTabs: openTabs,
      hiddenTabs: [],
      panelWidths,
      canToggleGrid2x2: gridCanFit,
      grid2x2Forced: false,
    };
  }

  // 3. If 2+ panels would be too cramped side-by-side, force crisp 2x2 cell grid
  if (gridCanFit) {
    return buildGridResolution(true);
  }

  // 4. Narrow desktop: show single primary tab if it fits comfortably with a readable feed
  if (maxRightBudget >= minSinglePanel) {
    const first = openTabs[0];
    return {
      mode: 'single',
      tier,
      sidebarWidthPx,
      visibleTabs: [first],
      hiddenTabs: openTabs.slice(1),
      panelWidths: {
        [first]: Math.max(minSinglePanel, Math.min(widths[first], maxRightBudget)),
      },
      canToggleGrid2x2: false,
      grid2x2Forced: false,
    };
  }

  // 5. Last resort: hide right panels so chat/agent feed stays usable
  return {
    mode: 'hidden',
    tier,
    sidebarWidthPx,
    visibleTabs: [],
    hiddenTabs: openTabs,
    panelWidths: {},
    canToggleGrid2x2: false,
    grid2x2Forced: false,
  };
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
      git: parsed.git ?? parsed.secondaryPanel,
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
      parsed.agentSideTabDesktop === 'preview' ||
      parsed.agentSideTabDesktop === 'git'
    ) {
      out.agentSideTabDesktop = parsed.agentSideTabDesktop;
    }
    if (parsed.agentDesktopPanels && typeof parsed.agentDesktopPanels === 'object') {
      out.agentDesktopPanels = resolveInitialDesktopPanels(parsed.agentDesktopPanels);
    }
    if (Array.isArray(parsed.agentPanelOrder)) {
      out.agentPanelOrder = sanitizeAgentPanelOrder(parsed.agentPanelOrder);
    }
    if (typeof parsed.preferGrid2x2 === 'boolean') {
      out.preferGrid2x2 = parsed.preferGrid2x2;
    }
    if (parsed.gridRowCount === 1 || parsed.gridRowCount === 2 || parsed.gridRowCount === 3) {
      out.gridRowCount = parsed.gridRowCount;
    }
    if (parsed.gridPanelRows && typeof parsed.gridPanelRows === 'object') {
      const cleaned: Partial<Record<AgentPanelKey, number>> = {};
      for (const k of ['plan', 'files', 'terminal', 'preview', 'git'] as const) {
        const val = (parsed.gridPanelRows as Record<string, unknown>)[k];
        if (typeof val === 'number' && Number.isInteger(val) && val >= 0 && val <= 2) {
          cleaned[k] = val;
        }
      }
      if (Object.keys(cleaned).length > 0) {
        out.gridPanelRows = cleaned;
      }
    }
    if (Array.isArray(parsed.gridRowRatios)) {
      const nums = parsed.gridRowRatios
        .map((v) => Number(v))
        .filter((v) => Number.isFinite(v) && v >= 0.15 && v <= 0.85);
      if (nums.length >= 1 && nums.length <= 3) {
        out.gridRowRatios = nums;
      }
    }
    if (
      parsed.filesPanelLayoutMode === 'auto' ||
      parsed.filesPanelLayoutMode === 'horizontal' ||
      parsed.filesPanelLayoutMode === 'vertical' ||
      parsed.filesPanelLayoutMode === 'tree' ||
      parsed.filesPanelLayoutMode === 'preview'
    ) {
      out.filesPanelLayoutMode = parsed.filesPanelLayoutMode;
    }
    if (typeof parsed.filesPanelSplitRatio === 'number' && Number.isFinite(parsed.filesPanelSplitRatio)) {
      out.filesPanelSplitRatio = clampFilesSplitRatio(parsed.filesPanelSplitRatio);
    }
    if (typeof parsed.grid2x2ColRatio === 'number' && Number.isFinite(parsed.grid2x2ColRatio)) {
      out.grid2x2ColRatio = clampGrid2x2Ratio(parsed.grid2x2ColRatio);
    }
    if (typeof parsed.grid2x2RowRatio === 'number' && Number.isFinite(parsed.grid2x2RowRatio)) {
      out.grid2x2RowRatio = clampGrid2x2Ratio(parsed.grid2x2RowRatio);
    }
    if (
      parsed.grid2x2ExpandedPanel === 'plan' ||
      parsed.grid2x2ExpandedPanel === 'files' ||
      parsed.grid2x2ExpandedPanel === 'terminal' ||
      parsed.grid2x2ExpandedPanel === 'preview' ||
      parsed.grid2x2ExpandedPanel === 'git'
    ) {
      out.grid2x2ExpandedPanel = parsed.grid2x2ExpandedPanel;
    } else if (parsed.grid2x2ExpandedPanel === null) {
      out.grid2x2ExpandedPanel = null;
    }
    if (parsed.workspaceSplitTree && typeof parsed.workspaceSplitTree === 'object') {
      out.workspaceSplitTree = sanitizeSplitTree(parsed.workspaceSplitTree, out.agentDesktopPanels);
    }
    if (parsed.layoutPresetsByTier && typeof parsed.layoutPresetsByTier === 'object') {
      out.layoutPresetsByTier = sanitizeLayoutPresetsByTier(parsed.layoutPresetsByTier);
    }
    if (parsed.paneDisplayPrefs && typeof parsed.paneDisplayPrefs === 'object') {
      const sanitizedPrefs = sanitizePaneDisplayPrefsMap(parsed.paneDisplayPrefs);
      if (Object.keys(sanitizedPrefs).length > 0) {
        out.paneDisplayPrefs = sanitizedPrefs;
      }
    }
    return out;
  } catch {
    return {};
  }
}
