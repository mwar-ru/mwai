import type { AgentDesktopPanels, AgentPanelKey } from './uiLayout';

export type WorkspacePaneKind = 'feed' | AgentPanelKey;
export type SplitDirection = 'horizontal' | 'vertical';

export interface SplitLeafNode {
  type: 'leaf';
  id: string;
  panel: WorkspacePaneKind;
}

export interface SplitBranchNode {
  type: 'split';
  id: string;
  direction: SplitDirection;
  /** Fraction [0..1] allocated to `first` child along `direction` axis */
  ratio: number;
  first: SplitLayoutNode;
  second: SplitLayoutNode;
}

export type SplitLayoutNode = SplitLeafNode | SplitBranchNode;

export const MIN_PANE_WIDTH_PX = 220;
export const MIN_FEED_WIDTH_PX = 380;
export const MIN_PANE_HEIGHT_PX = 150;
export const MIN_FEED_HEIGHT_PX = 220;
export const SPLITTER_SIZE_PX = 6;
export const MAX_SPLIT_LEAVES = 8;
/** Minimum width/height inside the Files pane required to show Tree + Preview side by side. */
export const FILES_AUTO_SINGLE_WIDTH_PX = 480;
export const FILES_AUTO_SINGLE_HEIGHT_PX = 280;
/** Minimum width of the chat/workspace area required to add the first side column. */
export const MIN_FIRST_COLUMN_WORKSPACE_WIDTH_PX =
  MIN_FEED_WIDTH_PX + MIN_PANE_WIDTH_PX + SPLITTER_SIZE_PX;
/** Tailwind `lg` breakpoint at which the pinned desktop sidebar column is rendered inline. */
export const PINNED_SIDEBAR_BREAKPOINT_PX = 1024;

/**
 * Computes the available width for the chat/workspace area, subtracting the pinned
 * left sidebar column width whenever it is actually rendered inline on desktop.
 */
export function computeAvailableWorkspaceWidth(
  viewportWidthPx: number,
  sidebarPinned: boolean,
  sidebarWidthPx: number,
): number {
  const safeViewport = Number.isFinite(viewportWidthPx) && viewportWidthPx > 0 ? viewportWidthPx : 0;
  if (!sidebarPinned || safeViewport < PINNED_SIDEBAR_BREAKPOINT_PX) {
    return Math.round(safeViewport);
  }
  const safeSidebar = Number.isFinite(sidebarWidthPx) && sidebarWidthPx > 0 ? sidebarWidthPx : 0;
  return Math.max(0, Math.round(safeViewport - safeSidebar));
}

/**
 * Returns true when the chat/workspace area itself (excluding any pinned left sidebar)
 * has enough horizontal room to add at least one side column next to the dialog feed.
 */
export function canEnableSplitWorkspace(workspaceWidthPx: number): boolean {
  return Number.isFinite(workspaceWidthPx) && workspaceWidthPx >= MIN_FIRST_COLUMN_WORKSPACE_WIDTH_PX;
}

const VALID_PANELS = new Set<WorkspacePaneKind>(['feed', 'plan', 'files', 'terminal', 'preview']);
const SIDE_PANEL_CYCLE: AgentPanelKey[] = ['files', 'terminal', 'plan', 'preview'];

let nextNodeCounter = 1;
export function createSplitNodeId(prefix: 'leaf' | 'split' = 'leaf'): string {
  nextNodeCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${nextNodeCounter.toString(36)}`;
}

export function getPaneMinSize(panel: WorkspacePaneKind): { width: number; height: number } {
  if (panel === 'feed') {
    return { width: MIN_FEED_WIDTH_PX, height: MIN_FEED_HEIGHT_PX };
  }
  return { width: MIN_PANE_WIDTH_PX, height: MIN_PANE_HEIGHT_PX };
}

/**
 * Recursively computes the minimum required width and height (in px) for a layout subtree,
 * accounting for splitter thickness between adjacent children.
 */
export function getMinSubtreeSize(node: SplitLayoutNode): { width: number; height: number } {
  if (node.type === 'leaf') {
    return getPaneMinSize(node.panel);
  }
  const a = getMinSubtreeSize(node.first);
  const b = getMinSubtreeSize(node.second);
  if (node.direction === 'horizontal') {
    return {
      width: a.width + b.width + SPLITTER_SIZE_PX,
      height: Math.max(a.height, b.height),
    };
  }
  return {
    width: Math.max(a.width, b.width),
    height: a.height + b.height + SPLITTER_SIZE_PX,
  };
}

/**
 * Clamps a proposed split ratio [0..1] against the real container size in pixels so
 * neither child subtree ever shrinks below its recursive minimum width/height threshold.
 */
export function clampSplitRatioForContainer(
  node: SplitBranchNode,
  containerPx: number,
  proposedRatio: number,
): number {
  const safeProposed = Number.isFinite(proposedRatio) ? proposedRatio : 0.5;
  const availablePx = Math.max(1, containerPx - SPLITTER_SIZE_PX);
  const firstMin = getMinSubtreeSize(node.first);
  const secondMin = getMinSubtreeSize(node.second);
  const minFirstPx = node.direction === 'horizontal' ? firstMin.width : firstMin.height;
  const minSecondPx = node.direction === 'horizontal' ? secondMin.width : secondMin.height;

  const totalMinPx = minFirstPx + minSecondPx;
  if (availablePx <= totalMinPx) {
    // Container is tighter than combined minimums: keep proportional balance based on mins
    return Math.round((minFirstPx / Math.max(1, totalMinPx)) * 1000) / 1000;
  }

  const minRatio = Math.max(0.12, minFirstPx / availablePx);
  const maxRatio = Math.min(0.88, 1 - minSecondPx / availablePx);
  if (minRatio >= maxRatio) {
    return Math.round(((minRatio + maxRatio) / 2) * 1000) / 1000;
  }
  const clamped = Math.max(minRatio, Math.min(maxRatio, safeProposed));
  return Math.round(clamped * 1000) / 1000;
}

export function canSplitPaneInBounds(
  currentPanel: WorkspacePaneKind,
  newPanel: WorkspacePaneKind,
  direction: SplitDirection,
  availableWidthPx: number,
  availableHeightPx: number,
): boolean {
  const curMin = getPaneMinSize(currentPanel);
  const nextMin = getPaneMinSize(newPanel);
  if (direction === 'horizontal') {
    return availableWidthPx >= curMin.width + nextMin.width + SPLITTER_SIZE_PX;
  }
  return availableHeightPx >= curMin.height + nextMin.height + SPLITTER_SIZE_PX;
}

export function countTreeLeaves(node: SplitLayoutNode): number {
  if (node.type === 'leaf') return 1;
  return countTreeLeaves(node.first) + countTreeLeaves(node.second);
}

export function collectTreePanels(node: SplitLayoutNode): WorkspacePaneKind[] {
  if (node.type === 'leaf') return [node.panel];
  return [...collectTreePanels(node.first), ...collectTreePanels(node.second)];
}

export function collectTreeLeaves(node: SplitLayoutNode): SplitLeafNode[] {
  if (node.type === 'leaf') return [node];
  return [...collectTreeLeaves(node.first), ...collectTreeLeaves(node.second)];
}

export function pickNextSuggestedPanel(tree: SplitLayoutNode): AgentPanelKey {
  const existing = new Set(collectTreePanels(tree));
  for (const candidate of SIDE_PANEL_CYCLE) {
    if (!existing.has(candidate)) return candidate;
  }
  return 'terminal';
}

export function createDefaultSplitTree(
  openPanels?: AgentPanelKey[] | AgentDesktopPanels | null,
): SplitLayoutNode {
  const feedLeaf: SplitLeafNode = {
    type: 'leaf',
    id: 'leaf-feed',
    panel: 'feed',
  };

  let sidePanels: AgentPanelKey[] = [];
  if (Array.isArray(openPanels)) {
    sidePanels = openPanels.filter(
      (p): p is AgentPanelKey => p === 'plan' || p === 'files' || p === 'terminal' || p === 'preview',
    );
  } else if (openPanels && typeof openPanels === 'object') {
    sidePanels = (['files', 'plan', 'terminal', 'preview'] as AgentPanelKey[]).filter(
      (k) => Boolean(openPanels[k]),
    );
  } else {
    sidePanels = ['files'];
  }

  if (sidePanels.length === 0) {
    return feedLeaf;
  }

  // Build right-side subtree from open panels
  let rightTree: SplitLayoutNode = {
    type: 'leaf',
    id: `leaf-${sidePanels[0]}`,
    panel: sidePanels[0],
  };

  for (let i = 1; i < sidePanels.length; i++) {
    const panel = sidePanels[i];
    // Alternate vertical/horizontal for compact DevTools grouping when 2+ side panels exist
    const dir: SplitDirection = i === 1 ? 'vertical' : 'horizontal';
    rightTree = {
      type: 'split',
      id: `split-init-${i}`,
      direction: dir,
      ratio: 0.5,
      first: rightTree,
      second: {
        type: 'leaf',
        id: `leaf-${panel}`,
        panel,
      },
    };
  }

  return {
    type: 'split',
    id: 'split-root',
    direction: 'horizontal',
    ratio: sidePanels.length >= 2 ? 0.54 : 0.62,
    first: feedLeaf,
    second: rightTree,
  };
}

/**
 * Splits a specific leaf pane into two panes (horizontal = side-by-side columns,
 * vertical = stacked rows) — exactly like DevTools / tmux / VS Code split panes.
 */
export function splitPaneNode(
  tree: SplitLayoutNode,
  leafId: string,
  direction: SplitDirection,
  newPanel?: WorkspacePaneKind,
): SplitLayoutNode {
  if (countTreeLeaves(tree) >= MAX_SPLIT_LEAVES) {
    return tree;
  }
  const panelToAdd: WorkspacePaneKind = newPanel ?? pickNextSuggestedPanel(tree);

  const visit = (node: SplitLayoutNode): SplitLayoutNode => {
    if (node.type === 'leaf') {
      if (node.id !== leafId) return node;
      return {
        type: 'split',
        id: createSplitNodeId('split'),
        direction,
        ratio: node.panel === 'feed' && direction === 'horizontal' ? 0.6 : 0.5,
        first: node,
        second: {
          type: 'leaf',
          id: createSplitNodeId('leaf'),
          panel: panelToAdd,
        },
      };
    }
    const nextFirst = visit(node.first);
    const nextSecond = visit(node.second);
    if (nextFirst === node.first && nextSecond === node.second) return node;
    return { ...node, first: nextFirst, second: nextSecond };
  };

  return visit(tree);
}

/**
 * Removes a leaf pane and collapses its parent split cleanly so the sibling expands
 * to occupy 100% of the freed space. Never removes the last `'feed'` pane!
 */
export function closePaneNode(tree: SplitLayoutNode, leafId: string): SplitLayoutNode {
  const leaves = collectTreeLeaves(tree);
  const target = leaves.find((l) => l.id === leafId);
  if (!target) return tree;
  if (leaves.length <= 1) return tree;

  // Never allow closing the sole remaining feed pane
  if (target.panel === 'feed') {
    const feedCount = leaves.filter((l) => l.panel === 'feed').length;
    if (feedCount <= 1) return tree;
  }

  const remove = (node: SplitLayoutNode): SplitLayoutNode | null => {
    if (node.type === 'leaf') {
      return node.id === leafId ? null : node;
    }
    const nextFirst = remove(node.first);
    const nextSecond = remove(node.second);
    if (nextFirst === null) return nextSecond;
    if (nextSecond === null) return nextFirst;
    if (nextFirst === node.first && nextSecond === node.second) return node;
    return { ...node, first: nextFirst, second: nextSecond };
  };

  return remove(tree) ?? tree;
}

export function updateSplitRatio(
  tree: SplitLayoutNode,
  splitId: string,
  nextRatio: number,
): SplitLayoutNode {
  const clamped = Math.max(0.12, Math.min(0.88, Math.round(nextRatio * 1000) / 1000));
  const visit = (node: SplitLayoutNode): SplitLayoutNode => {
    if (node.type === 'leaf') return node;
    if (node.id === splitId) {
      return { ...node, ratio: clamped };
    }
    const nextFirst = visit(node.first);
    const nextSecond = visit(node.second);
    if (nextFirst === node.first && nextSecond === node.second) return node;
    return { ...node, first: nextFirst, second: nextSecond };
  };
  return visit(tree);
}

export function setPanePanel(
  tree: SplitLayoutNode,
  leafId: string,
  nextPanel: WorkspacePaneKind,
): SplitLayoutNode {
  if (!VALID_PANELS.has(nextPanel)) return tree;
  const leaves = collectTreeLeaves(tree);
  const target = leaves.find((l) => l.id === leafId);
  if (!target || target.panel === nextPanel) return tree;

  // Prevent switching away from the sole 'feed' pane so the user can never lose the chat feed
  if (target.panel === 'feed' && nextPanel !== 'feed') {
    const feedCount = leaves.filter((l) => l.panel === 'feed').length;
    if (feedCount <= 1) return tree;
  }

  const visit = (node: SplitLayoutNode): SplitLayoutNode => {
    if (node.type === 'leaf') {
      return node.id === leafId ? { ...node, panel: nextPanel } : node;
    }
    const nextFirst = visit(node.first);
    const nextSecond = visit(node.second);
    if (nextFirst === node.first && nextSecond === node.second) return node;
    return { ...node, first: nextFirst, second: nextSecond };
  };
  return visit(tree);
}

/**
 * Toggles a side panel from the top toolbar:
 * - If already open anywhere in the split tree, closes it (collapsing its split).
 * - If not open:
 *   - When only `feed` is open, splits `feed` horizontally to dock the panel on the right.
 *   - When one or more side panels exist, splits the last side panel vertically (or horizontally if already deep)
 *     so the new block appears cleanly in the DevTools workspace.
 */
export function togglePanelInSplitTree(
  tree: SplitLayoutNode,
  panel: AgentPanelKey,
): SplitLayoutNode {
  const leaves = collectTreeLeaves(tree);
  const existing = leaves.find((l) => l.panel === panel);
  if (existing) {
    return closePaneNode(tree, existing.id);
  }
  const sideLeaves = leaves.filter((l) => l.panel !== 'feed');
  if (sideLeaves.length === 0) {
    const feedLeaf = leaves[0];
    return splitPaneNode(tree, feedLeaf.id, 'horizontal', panel);
  }
  const targetLeaf = sideLeaves[sideLeaves.length - 1];
  const dir: SplitDirection = sideLeaves.length % 2 === 1 ? 'vertical' : 'horizontal';
  return splitPaneNode(tree, targetLeaf.id, dir, panel);
}

export function deriveDesktopPanelsFromTree(tree: SplitLayoutNode): AgentDesktopPanels {
  const panels = new Set(collectTreePanels(tree));
  return {
    plan: panels.has('plan'),
    files: panels.has('files'),
    terminal: panels.has('terminal'),
    preview: panels.has('preview'),
  };
}

/**
 * Validates and sanitizes a persisted SplitLayoutNode from localStorage.
 * Guarantees at least one `'feed'` leaf exists and all ratios & IDs are valid.
 */
export function sanitizeSplitTree(
  raw: unknown,
  fallbackPanels?: AgentDesktopPanels | AgentPanelKey[] | null,
): SplitLayoutNode {
  const seenIds = new Set<string>();
  const ensureId = (candidate: unknown, prefix: 'leaf' | 'split'): string => {
    const base = typeof candidate === 'string' && candidate.trim() ? candidate.trim() : createSplitNodeId(prefix);
    if (!seenIds.has(base)) {
      seenIds.add(base);
      return base;
    }
    const fresh = createSplitNodeId(prefix);
    seenIds.add(fresh);
    return fresh;
  };

  let leavesCount = 0;
  const parseNode = (node: unknown, depth: number): SplitLayoutNode | null => {
    if (!node || typeof node !== 'object' || depth > 8) return null;
    const obj = node as Record<string, unknown>;
    if (obj.type === 'leaf') {
      if (leavesCount >= MAX_SPLIT_LEAVES) return null;
      const panel = obj.panel as WorkspacePaneKind;
      if (!VALID_PANELS.has(panel)) return null;
      leavesCount += 1;
      return {
        type: 'leaf',
        id: ensureId(obj.id, 'leaf'),
        panel,
      };
    }
    if (obj.type === 'split') {
      const direction: SplitDirection = obj.direction === 'vertical' ? 'vertical' : 'horizontal';
      const first = parseNode(obj.first, depth + 1);
      const second = parseNode(obj.second, depth + 1);
      if (first && second) {
        const rawRatio = Number(obj.ratio);
        const ratio = Number.isFinite(rawRatio)
          ? Math.max(0.15, Math.min(0.85, Math.round(rawRatio * 1000) / 1000))
          : 0.5;
        return {
          type: 'split',
          id: ensureId(obj.id, 'split'),
          direction,
          ratio,
          first,
          second,
        };
      }
      return first ?? second;
    }
    return null;
  };

  const parsed = parseNode(raw, 0);
  if (!parsed) {
    return createDefaultSplitTree(fallbackPanels);
  }
  if (!collectTreePanels(parsed).includes('feed')) {
    return {
      type: 'split',
      id: ensureId('split-feed-recovery', 'split'),
      direction: 'horizontal',
      ratio: 0.58,
      first: { type: 'leaf', id: ensureId('leaf-feed', 'leaf'), panel: 'feed' },
      second: parsed,
    };
  }
  return parsed;
}
