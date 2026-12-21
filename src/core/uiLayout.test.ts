import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampDesktopColumnWidths,
  getActiveDesktopPanelTabs,
  isVerticalLayoutViewport,
  isWideMultiColumnViewport,
  parsePersistedDesktopColumnWidths,
  parsePersistedUiNavState,
  resolveInitialAgentSideTab,
  resolveInitialDesktopPanels,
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

test('multi-column desktop panel resolution and width clamping work cleanly', () => {
  const panels = resolveInitialDesktopPanels({ plan: false, files: true, terminal: true, preview: false });
  assert.deepEqual(getActiveDesktopPanelTabs(panels, true), ['files', 'terminal']);
  assert.deepEqual(getActiveDesktopPanelTabs(panels, false), ['files']);

  const clamped = clampDesktopColumnWidths({ sidebar: 50, primaryPanel: 1200, secondaryPanel: 900 }, 1680);
  assert.equal(clamped.sidebar, 196);
  assert.equal(clamped.primaryPanel, 640);
  assert.equal(clamped.secondaryPanel, 640);

  const parsedWidths = parsePersistedDesktopColumnWidths(JSON.stringify({ sidebar: 310, primaryPanel: 440 }));
  assert.equal(parsedWidths.sidebar, 310);
  assert.equal(parsedWidths.primaryPanel, 440);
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
});
