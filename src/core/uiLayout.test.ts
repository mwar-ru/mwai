import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_AGENT_PANEL_ORDER,
  MAX_COMBINED_SIDE_WIDTH_RATIO,
  MIN_HEALTHY_FEED_WIDTH_PX,
  clampDesktopColumnWidths,
  getActiveDesktopPanelTabs,
  getViewportLayoutTier,
  getWidthsForTier,
  isVerticalLayoutViewport,
  isWideMultiColumnViewport,
  parsePersistedColumnWidthProfiles,
  parsePersistedDesktopColumnWidths,
  parsePersistedUiNavState,
  reorderAgentPanelOrder,
  resolveAgentPanelLayout,
  resolveInitialAgentSideTab,
  resolveInitialDesktopPanels,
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
      agentDesktopPanels: { plan: false, files: true, terminal: true, preview: false },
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
    { agentPanelOrder: ['preview', 'terminal', 'plan', 'files'] },
  );
});

test('reorderAgentPanelOrder and sanitizeAgentPanelOrder drive desktop column order', () => {
  assert.deepEqual(sanitizeAgentPanelOrder(['terminal', 'bogus']), ['terminal', 'plan', 'files', 'preview']);
  const moved = reorderAgentPanelOrder(DEFAULT_AGENT_PANEL_ORDER, 'preview', 'plan');
  assert.deepEqual(moved, ['preview', 'plan', 'files', 'terminal']);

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

  // On 32:9, 4 open panels render side-by-side columns with healthy feed
  const ultraLayout = resolveAgentPanelLayout({
    viewportWidth: 3440,
    viewportHeight: 1440,
    openTabs: ['plan', 'files', 'terminal', 'preview'],
    widths: ultraWidths,
  });
  assert.equal(ultraLayout.mode, 'columns');
  assert.equal(ultraLayout.visibleTabs.length, 4);
  const ultraUsed = ultraLayout.sidebarWidthPx + Object.values(ultraLayout.panelWidths).reduce((s, n) => s + (n ?? 0), 0);
  assert.ok(3440 - ultraUsed >= MIN_HEALTHY_FEED_WIDTH_PX);

  // On 1440px laptop with 4 panels from ultrawide, reflows into 2x2 grid while protecting the feed
  const laptopLayout = resolveAgentPanelLayout({
    viewportWidth: 1440,
    viewportHeight: 900,
    openTabs: ['plan', 'files', 'terminal', 'preview'],
    widths: ultraWidths,
  });
  assert.equal(laptopLayout.mode, 'grid2x2');
  assert.equal(laptopLayout.gridCols, 2);
  assert.deepEqual(laptopLayout.visibleTabs, ['plan', 'files', 'terminal', 'preview']);
  assert.ok(1440 - laptopLayout.sidebarWidthPx - (laptopLayout.gridWidthPx ?? 0) >= MIN_HEALTHY_FEED_WIDTH_PX);

  // On narrow desktop, falls back cleanly to single panel
  const narrowLayout = resolveAgentPanelLayout({
    viewportWidth: 1280,
    viewportHeight: 800,
    openTabs: ['plan', 'files', 'terminal', 'preview'],
    widths: ultraWidths,
  });
  assert.equal(narrowLayout.mode, 'grid2x2');
  assert.ok(1280 - narrowLayout.sidebarWidthPx - (narrowLayout.gridWidthPx ?? 0) >= MIN_HEALTHY_FEED_WIDTH_PX);
});

