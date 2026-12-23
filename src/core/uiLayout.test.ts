import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_AGENT_PANEL_ORDER,
  MAX_COMBINED_SIDE_WIDTH_RATIO,
  MIN_HEALTHY_FEED_WIDTH_PX,
  MIN_SIDEBAR_WIDTH_PX,
  clampDesktopColumnWidths,
  clampSidebarWidthForWorkspace,
  clampGrid2x2Ratio,
  clampGridRowRatios,
  getActiveDesktopPanelTabs,
  getViewportLayoutTier,
  getWidthsForTier,
  isVerticalLayoutViewport,
  isWideMultiColumnViewport,
  moveAgentPanelDirection,
  movePanelBetweenGridRows,
  parsePersistedColumnWidthProfiles,
  parsePersistedDesktopColumnWidths,
  parsePersistedUiNavState,
  reorderAgentPanelOrder,
  resolveAgentPanelLayout,
  resolveGrid2x2Geometry,
  resolveInitialAgentSideTab,
  resolveInitialDesktopPanels,
  resolveMultiRowGridRows,
  sanitizeAgentPanelOrder,
} from './uiLayout';

test('isVerticalLayoutViewport and isWideMultiColumnViewport classify viewports accurately', () => {
  assert.equal(isVerticalLayoutViewport(390, 844), true);
  assert.equal(isVerticalLayoutViewport(768, 1024), true);
  assert.equal(isVerticalLayoutViewport(1024, 768), true);
  assert.equal(isVerticalLayoutViewport(1280, 1440), true);
  assert.equal(isVerticalLayoutViewport(1440, 900), false);
  assert.equal(isVerticalLayoutViewport(1280, 800), false);

  assert.equal(isWideMultiColumnViewport(1440, 900), false);
  assert.equal(isWideMultiColumnViewport(1600, 900), true);
  assert.equal(isWideMultiColumnViewport(1600, 1800), false);
});

test('resolveInitialAgentSideTab keeps vertical startup on feed while restoring desktop panel state', () => {
  assert.equal(resolveInitialAgentSideTab('files', true), 'none');
  assert.equal(resolveInitialAgentSideTab('terminal', true), 'none');
  assert.equal(resolveInitialAgentSideTab(undefined, true), 'none');

  assert.equal(resolveInitialAgentSideTab('files', false), 'files');
  assert.equal(resolveInitialAgentSideTab('plan', false), 'plan');
  assert.equal(resolveInitialAgentSideTab('terminal', false), 'terminal');
  assert.equal(resolveInitialAgentSideTab('preview', false), 'preview');
  assert.equal(resolveInitialAgentSideTab('none', false), 'none');
  assert.equal(resolveInitialAgentSideTab(undefined, false), 'files');
  assert.equal(resolveInitialAgentSideTab('invalid', false), 'files');
});

test('independent desktop column widths allow up to 80% combined and never scale sibling panels during drag', () => {
  const panels = resolveInitialDesktopPanels({ plan: true, files: true, terminal: true, preview: true });
  const openTabs = getActiveDesktopPanelTabs(panels, true);
  assert.deepEqual(openTabs, ['plan', 'files', 'terminal', 'preview']);
  assert.deepEqual(getActiveDesktopPanelTabs(panels, false), ['plan']);

  // Single-column drag clamps only the active column; siblings remain untouched
  const dragged = clampDesktopColumnWidths(
    { sidebar: 200, plan: 240, files: 900, terminal: 260, preview: 260 },
    1680,
    'files',
    openTabs,
  );
  assert.equal(dragged.sidebar, 200);
  assert.equal(dragged.plan, 240);
  assert.equal(dragged.terminal, 260);
  assert.equal(dragged.preview, 260);
  const total = dragged.sidebar + dragged.plan + dragged.files + dragged.terminal + dragged.preview;
  assert.equal(total, Math.round(1680 * MAX_COMBINED_SIDE_WIDTH_RATIO));

  // Legacy primaryPanel/secondaryPanel migration works cleanly
  const migrated = parsePersistedDesktopColumnWidths(
    JSON.stringify({ sidebar: 310, primaryPanel: 440, secondaryPanel: 375 }),
  );
  assert.equal(migrated.sidebar, 310);
  assert.equal(migrated.plan, 440);
  assert.equal(migrated.files, 440);
  assert.equal(migrated.terminal, 375);
  assert.equal(migrated.preview, 375);

  // New independent keys persist separately
  const independent = parsePersistedDesktopColumnWidths(
    JSON.stringify({ sidebar: 260, plan: 290, files: 340, terminal: 410, preview: 455 }),
  );
  assert.equal(independent.plan, 290);
  assert.equal(independent.files, 340);
  assert.equal(independent.terminal, 410);
  assert.equal(independent.preview, 455);
});

test('parsePersistedUiNavState restores valid mode, ids, panels, and desktop tab safely', () => {
  assert.deepEqual(
    parsePersistedUiNavState(
      JSON.stringify({
        mode: 'agent',
        activeChatId: 'chat-2',
        activeProjectId: 'proj-9',
        agentSideTabDesktop: 'terminal',
        agentDesktopPanels: { plan: false, files: true, terminal: true, preview: false },
      }),
    ),
    {
      mode: 'agent',
      activeChatId: 'chat-2',
      activeProjectId: 'proj-9',
      agentSideTabDesktop: 'terminal',
      agentDesktopPanels: { plan: false, files: true, terminal: true, preview: false, git: false },
    },
  );
  assert.deepEqual(parsePersistedUiNavState('{invalid'), {});
  assert.deepEqual(
    parsePersistedUiNavState(JSON.stringify({ mode: 'weird', agentSideTabDesktop: 'bogus' })),
    {},
  );
  assert.deepEqual(
    parsePersistedUiNavState(
      JSON.stringify({ agentPanelOrder: ['preview', 'terminal', 'invalid', 'preview'] }),
    ),
    { agentPanelOrder: ['preview', 'terminal', 'plan', 'files', 'git'] },
  );
});

test('reorderAgentPanelOrder and sanitizeAgentPanelOrder drive desktop column order', () => {
  assert.deepEqual(sanitizeAgentPanelOrder(['terminal', 'bogus']), ['terminal', 'plan', 'files', 'preview', 'git']);
  const moved = reorderAgentPanelOrder(DEFAULT_AGENT_PANEL_ORDER, 'preview', 'plan');
  assert.deepEqual(moved, ['preview', 'plan', 'files', 'terminal', 'git']);

  const panels = resolveInitialDesktopPanels({ plan: true, files: false, terminal: true, preview: true });
  assert.deepEqual(getActiveDesktopPanelTabs(panels, true, moved), ['preview', 'plan', 'terminal']);
  assert.deepEqual(getActiveDesktopPanelTabs(panels, false, moved), ['preview']);
});

test('per-viewport-tier profiles preserve 32:9 sizes independently and reflow to 2x2 or single on smaller screens', () => {
  assert.equal(getViewportLayoutTier(3440, 1440), 'ultrawide');
  assert.equal(getViewportLayoutTier(1920, 1080), 'wide');
  assert.equal(getViewportLayoutTier(1440, 900), 'desktop');
  assert.equal(getViewportLayoutTier(1024, 768), 'compact');

  const profiles = parsePersistedColumnWidthProfiles(
    JSON.stringify({
      ultrawide: { sidebar: 320, plan: 480, files: 460, terminal: 620, preview: 680 },
      desktop: { sidebar: 210, plan: 260, files: 250, terminal: 280, preview: 300 },
    }),
  );
  const ultraWidths = getWidthsForTier(profiles, 'ultrawide', 3440, ['plan', 'files', 'terminal', 'preview']);
  assert.equal(ultraWidths.preview, 680);
  // Wide has no saved profile -> falls back to sane wide defaults
  const wideWidths = getWidthsForTier(profiles, 'wide', 1920, ['plan', 'files']);
  assert.equal(wideWidths.sidebar, 248);

  // On 32:9, 4 open panels render side-by-side columns with healthy feed and can manually toggle to 2x2
  const ultraLayout = resolveAgentPanelLayout({
    viewportWidth: 3440,
    viewportHeight: 1440,
    openTabs: ['plan', 'files', 'terminal', 'preview'],
    widths: ultraWidths,
  });
  assert.equal(ultraLayout.mode, 'columns');
  assert.equal(ultraLayout.canToggleGrid2x2, true);
  assert.equal(ultraLayout.grid2x2Forced, false);
  assert.equal(ultraLayout.visibleTabs.length, 4);
  const ultraUsed = ultraLayout.sidebarWidthPx + Object.values(ultraLayout.panelWidths).reduce((s, n) => s + (n ?? 0), 0);
  assert.ok(3440 - ultraUsed >= MIN_HEALTHY_FEED_WIDTH_PX);

  // User can switch to 2x2 anytime on wide/ultrawide screens
  const ultraManualGrid = resolveAgentPanelLayout({
    viewportWidth: 3440,
    viewportHeight: 1440,
    openTabs: ['plan', 'files', 'terminal', 'preview'],
    widths: ultraWidths,
    preferGrid2x2: true,
  });
  assert.equal(ultraManualGrid.mode, 'grid2x2');
  assert.equal(ultraManualGrid.canToggleGrid2x2, true);
  assert.equal(ultraManualGrid.grid2x2Forced, false);

  // Raised +20% mandatory threshold: 4 panels at 1680px forces 2x2 instead of cramped columns
  const midWideLayout = resolveAgentPanelLayout({
    viewportWidth: 1680,
    viewportHeight: 1000,
    openTabs: ['plan', 'files', 'terminal', 'preview'],
    widths: wideWidths,
  });
  assert.equal(midWideLayout.mode, 'grid2x2');
  assert.equal(midWideLayout.grid2x2Forced, true);
  assert.equal(midWideLayout.canToggleGrid2x2, false);

  // On 1440px laptop with 4 panels from ultrawide, forces 2x2 grid while protecting the feed
  const laptopLayout = resolveAgentPanelLayout({
    viewportWidth: 1440,
    viewportHeight: 900,
    openTabs: ['plan', 'files', 'terminal', 'preview'],
    widths: ultraWidths,
  });
  assert.equal(laptopLayout.mode, 'grid2x2');
  assert.equal(laptopLayout.grid2x2Forced, true);
  assert.equal(laptopLayout.gridCols, 2);
  assert.deepEqual(laptopLayout.visibleTabs, ['plan', 'files', 'terminal', 'preview']);
  assert.ok(1440 - laptopLayout.sidebarWidthPx - (laptopLayout.gridWidthPx ?? 0) >= MIN_HEALTHY_FEED_WIDTH_PX);

  // On 1280px desktop, still protects the feed cleanly
  const narrowLayout = resolveAgentPanelLayout({
    viewportWidth: 1280,
    viewportHeight: 800,
    openTabs: ['plan', 'files', 'terminal', 'preview'],
    widths: ultraWidths,
  });
  assert.equal(narrowLayout.mode, 'grid2x2');
  assert.equal(narrowLayout.grid2x2Forced, true);
  assert.ok(1280 - narrowLayout.sidebarWidthPx - (narrowLayout.gridWidthPx ?? 0) >= MIN_HEALTHY_FEED_WIDTH_PX);

  // preferGrid2x2 + split ratios + expanded panel persist safely in UI nav state
  assert.deepEqual(
    parsePersistedUiNavState(
      JSON.stringify({
        preferGrid2x2: true,
        grid2x2ColRatio: 0.62,
        grid2x2RowRatio: 0.35,
        grid2x2ExpandedPanel: 'files',
      }),
    ),
    {
      preferGrid2x2: true,
      grid2x2ColRatio: 0.62,
      grid2x2RowRatio: 0.35,
      grid2x2ExpandedPanel: 'files',
    },
  );
  assert.equal(clampGrid2x2Ratio(0.05), 0.2);
  assert.equal(clampGrid2x2Ratio(0.95), 0.8);
});

test('resolveGrid2x2Geometry fills freed space for 2 and 3 panels and exposes adjacent expand toggles', () => {
  // 2 panels: stacked full-width rows with draggable horizontal divider
  const g2 = resolveGrid2x2Geometry(['plan', 'files']);
  assert.equal(g2.showColSplitter, false);
  assert.equal(g2.showRowSplitter, true);
  assert.equal(g2.cells[0].gridColumn, '1 / 4');
  assert.equal(g2.cells[1].gridColumn, '1 / 4');

  // 3 panels (default): BL panel (terminal) expands horizontally into BR; TR (files) and BL (terminal) are adjacent
  const g3Default = resolveGrid2x2Geometry(['plan', 'files', 'terminal']);
  assert.equal(g3Default.activeExpandedPanel, 'terminal');
  assert.equal(g3Default.cells[0].canExpand, false);
  assert.equal(g3Default.cells[1].canExpand, true);
  assert.equal(g3Default.cells[1].isExpanded, false);
  assert.equal(g3Default.cells[2].canExpand, true);
  assert.equal(g3Default.cells[2].isExpanded, true);
  assert.equal(g3Default.cells[2].gridColumn, '1 / 4');
  assert.equal(g3Default.colSplitterRow, '1 / 2');
  assert.equal(g3Default.rowSplitterCol, '1 / 4');

  // 3 panels with TR (files) selected to expand vertically into BR
  const g3Right = resolveGrid2x2Geometry(['plan', 'files', 'terminal'], 'files');
  assert.equal(g3Right.activeExpandedPanel, 'files');
  assert.equal(g3Right.cells[1].isExpanded, true);
  assert.equal(g3Right.cells[1].gridRow, '1 / 4');
  assert.equal(g3Right.cells[2].isExpanded, false);
  assert.equal(g3Right.cells[2].gridColumn, '1 / 2');
  assert.equal(g3Right.colSplitterRow, '1 / 4');
  assert.equal(g3Right.rowSplitterCol, '1 / 2');

  // 4 panels: classic 2x2 quadrants with vertical, horizontal, and center drag handles
  const g4 = resolveGrid2x2Geometry(['plan', 'files', 'terminal', 'preview']);
  assert.equal(g4.showColSplitter, true);
  assert.equal(g4.showRowSplitter, true);
  assert.equal(g4.showCenterHandle, true);
  assert.equal(g4.cells.every((c) => !c.canExpand), true);
});

test('multi-row grid distributes panels across 1, 2, or 3 rows and moves panels cleanly', () => {
  const all4 = ['plan', 'files', 'terminal', 'preview'] as const;
  assert.deepEqual(resolveMultiRowGridRows([...all4], 1), [
    { rowIndex: 0, panels: ['plan', 'files', 'terminal', 'preview'] },
  ]);
  assert.deepEqual(resolveMultiRowGridRows([...all4], 2), [
    { rowIndex: 0, panels: ['plan', 'files'] },
    { rowIndex: 1, panels: ['terminal', 'preview'] },
  ]);
  assert.deepEqual(resolveMultiRowGridRows([...all4], 3), [
    { rowIndex: 0, panels: ['plan', 'files'] },
    { rowIndex: 1, panels: ['terminal'] },
    { rowIndex: 2, panels: ['preview'] },
  ]);

  // Moving `files` down from row 0 to row 1 in 3-row mode places it cleanly in row 1
  const nextRows = movePanelBetweenGridRows(undefined, [...all4], 3, 'files', 'down');
  assert.deepEqual(resolveMultiRowGridRows([...all4], 3, nextRows), [
    { rowIndex: 0, panels: ['plan'] },
    { rowIndex: 1, panels: ['files', 'terminal'] },
    { rowIndex: 2, panels: ['preview'] },
  ]);

  // Reordering panel left/right in visible list
  const swapped = moveAgentPanelDirection([...all4], [...all4], 'files', 'prev');
  assert.deepEqual(swapped, ['files', 'plan', 'terminal', 'preview', 'git']);

  assert.deepEqual(clampGridRowRatios([0.5, 0.25, 0.25], 3), [0.5, 0.25, 0.25]);
  assert.equal(clampGridRowRatios(undefined, 3).length, 3);

  assert.deepEqual(
    parsePersistedUiNavState(
      JSON.stringify({
        gridRowCount: 3,
        gridPanelRows: { files: 1, invalid: 2, preview: 2 },
        filesPanelLayoutMode: 'horizontal',
        filesPanelSplitRatio: 0.35,
      }),
    ),
    {
      gridRowCount: 3,
      gridPanelRows: { files: 1, preview: 2 },
      filesPanelLayoutMode: 'horizontal',
      filesPanelSplitRatio: 0.35,
    },
  );
  assert.equal(
    parsePersistedUiNavState(JSON.stringify({ filesPanelSplitRatio: 0.99 })).filesPanelSplitRatio,
    0.82,
  );
});

test('clampSidebarWidthForWorkspace shrinks freely to MIN_SIDEBAR_WIDTH_PX and stops at workspace minimum', () => {
  assert.equal(clampSidebarWidthForWorkspace(120, 1440, 606), MIN_SIDEBAR_WIDTH_PX);
  assert.equal(clampSidebarWidthForWorkspace(260, 1440, 606), 260);
  // 1440 - 606 = 834 max sidebar width (no artificial 440px / 28% lock)
  assert.equal(clampSidebarWidthForWorkspace(950, 1440, 606), 834);
  // Narrow viewport with wide minimum still allows shrinking down to 196px
  assert.equal(clampSidebarWidthForWorkspace(196, 900, 800), MIN_SIDEBAR_WIDTH_PX);
  assert.equal(clampSidebarWidthForWorkspace(400, 900, 800), MIN_SIDEBAR_WIDTH_PX);
});
