import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_AGENT_PANEL_ORDER,
  MAX_COMBINED_SIDE_WIDTH_RATIO,
  clampDesktopColumnWidths,
  getActiveDesktopPanelTabs,
  isVerticalLayoutViewport,
  isWideMultiColumnViewport,
  parsePersistedDesktopColumnWidths,
  parsePersistedUiNavState,
  reorderAgentPanelOrder,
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
