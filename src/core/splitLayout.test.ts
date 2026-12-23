import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canEnableSplitWorkspace,
  canSplitPaneInBounds,
  clampSplitRatioForContainer,
  closePaneNode,
  collectTreeLeaves,
  collectTreePanels,
  computeAvailableWorkspaceWidth,
  countTreeLeaves,
  createDefaultSplitTree,
  deriveDesktopPanelsFromTree,
  getMinSubtreeSize,
  MIN_FEED_HEIGHT_PX,
  MIN_FEED_WIDTH_PX,
  MIN_FIRST_COLUMN_WORKSPACE_WIDTH_PX,
  MIN_PANE_HEIGHT_PX,
  MIN_PANE_WIDTH_PX,
  sanitizeSplitTree,
  setPanePanel,
  splitPaneNode,
  SPLITTER_SIZE_PX,
  togglePanelInSplitTree,
  updateSplitRatio,
  type SplitBranchNode,
} from './splitLayout';

describe('splitLayout recursive DevTools builder', () => {
  it('builds a clean default split tree with feed and requested side panels', () => {
    const empty = createDefaultSplitTree([]);
    assert.equal(empty.type, 'leaf');
    assert.deepEqual(collectTreePanels(empty), ['feed']);

    const withFiles = createDefaultSplitTree(['files']);
    assert.equal(withFiles.type, 'split');
    assert.deepEqual(collectTreePanels(withFiles), ['feed', 'files']);
    assert.deepEqual(deriveDesktopPanelsFromTree(withFiles), {
      plan: false,
      files: true,
      terminal: false,
      preview: false,
    });
  });

  it('supports arbitrary nested layouts (e.g. 2 rows + 3 columns where one pane spans 2 of 3 columns)', () => {
    // Start with feed only, split vertically into 2 rows, then split top row into 2 columns
    // and split bottom row into 3 columns — verifying full DevTools freedom!
    let tree = createDefaultSplitTree([]);
    const feedId = collectTreeLeaves(tree)[0].id;

    // Row 1 (feed) + Row 2 (terminal)
    tree = splitPaneNode(tree, feedId, 'vertical', 'terminal');
    assert.equal(countTreeLeaves(tree), 2);

    // Split Row 1 horizontally: feed + files
    tree = splitPaneNode(tree, feedId, 'horizontal', 'files');
    assert.equal(countTreeLeaves(tree), 3);

    // Split Row 2 (terminal) horizontally twice -> 3 columns in Row 2!
    const termLeaf = collectTreeLeaves(tree).find((l) => l.panel === 'terminal')!;
    tree = splitPaneNode(tree, termLeaf.id, 'horizontal', 'plan');
    const planLeaf = collectTreeLeaves(tree).find((l) => l.panel === 'plan')!;
    tree = splitPaneNode(tree, planLeaf.id, 'horizontal', 'preview');

    assert.equal(countTreeLeaves(tree), 5);
    assert.deepEqual(
      new Set(collectTreePanels(tree)),
      new Set(['feed', 'files', 'terminal', 'plan', 'preview']),
    );

    // Verify recursive min width and min height calculation
    const minSize = getMinSubtreeSize(tree);
    const expectedRow2MinW = MIN_PANE_WIDTH_PX * 3 + SPLITTER_SIZE_PX * 2;
    const expectedTotalMinH = MIN_FEED_HEIGHT_PX + MIN_PANE_HEIGHT_PX + SPLITTER_SIZE_PX;
    assert.equal(minSize.width, expectedRow2MinW);
    assert.equal(minSize.height, expectedTotalMinH);
  });

  it('clamps split ratios so neither child falls below its minimum pixel width or height', () => {
    const tree = createDefaultSplitTree(['files']) as SplitBranchNode;
    // Container width = 1000px; feed min = 300px, files min = 220px, splitter = 6px -> avail = 994px
    const tooSmall = clampSplitRatioForContainer(tree, 1000, 0.05);
    assert.ok(tooSmall * (1000 - SPLITTER_SIZE_PX) >= MIN_FEED_WIDTH_PX - 1);

    const tooLarge = clampSplitRatioForContainer(tree, 1000, 0.98);
    assert.ok((1 - tooLarge) * (1000 - SPLITTER_SIZE_PX) >= MIN_PANE_WIDTH_PX - 1);

    // Vertical split height clamping
    const vertTree = splitPaneNode(createDefaultSplitTree([]), 'leaf-feed', 'vertical', 'terminal') as SplitBranchNode;
    const vTooSmall = clampSplitRatioForContainer(vertTree, 600, 0.05);
    assert.ok(vTooSmall * (600 - SPLITTER_SIZE_PX) >= MIN_FEED_HEIGHT_PX - 1);
    const vTooLarge = clampSplitRatioForContainer(vertTree, 600, 0.95);
    assert.ok((1 - vTooLarge) * (600 - SPLITTER_SIZE_PX) >= MIN_PANE_HEIGHT_PX - 1);
  });

  it('checks whether a pane has enough bounds to split horizontally or vertically', () => {
    assert.equal(canSplitPaneInBounds('feed', 'files', 'horizontal', 620, 500), true);
    assert.equal(canSplitPaneInBounds('feed', 'files', 'horizontal', 560, 500), false);
    assert.equal(canSplitPaneInBounds('files', 'terminal', 'vertical', 400, 320), true);
    assert.equal(canSplitPaneInBounds('files', 'terminal', 'vertical', 400, 260), false);
  });

  it('computes first-column eligibility from chat workspace width subtracting pinned sidebar', () => {
    // At 1040px viewport with a 460px pinned sidebar, remaining chat width is 580px (< 606px) -> disabled
    const narrowChat = computeAvailableWorkspaceWidth(1040, true, 460);
    assert.equal(narrowChat, 580);
    assert.equal(canEnableSplitWorkspace(narrowChat), false);

    // Same 1040px viewport with unpinned sidebar -> full 1040px available -> enabled
    const unpinnedChat = computeAvailableWorkspaceWidth(1040, false, 460);
    assert.equal(unpinnedChat, 1040);
    assert.equal(canEnableSplitWorkspace(unpinnedChat), true);

    // Compact 640px desktop window (below lg breakpoint, sidebar is drawer) -> 640px >= 606px -> enabled
    const compactWindow = computeAvailableWorkspaceWidth(640, true, 248);
    assert.equal(compactWindow, 640);
    assert.equal(canEnableSplitWorkspace(compactWindow), true);

    // Mobile phone 480px -> below MIN_FIRST_COLUMN_WORKSPACE_WIDTH_PX (606px) -> disabled
    assert.equal(canEnableSplitWorkspace(480), false);
    assert.equal(
      MIN_FIRST_COLUMN_WORKSPACE_WIDTH_PX,
      MIN_FEED_WIDTH_PX + MIN_PANE_WIDTH_PX + SPLITTER_SIZE_PX,
    );
  });

  it('collapses parent split when closing a pane and protects the last feed pane', () => {
    let tree = createDefaultSplitTree(['files']);
    const filesLeaf = collectTreeLeaves(tree).find((l) => l.panel === 'files')!;
    const feedLeaf = collectTreeLeaves(tree).find((l) => l.panel === 'feed')!;

    // Cannot close sole feed pane
    const afterTryCloseFeed = closePaneNode(tree, feedLeaf.id);
    assert.equal(countTreeLeaves(afterTryCloseFeed), 2);

    // Closing files collapses back to single feed leaf
    tree = closePaneNode(tree, filesLeaf.id);
    assert.equal(tree.type, 'leaf');
    assert.equal(tree.panel, 'feed');
  });

  it('switches panel type in a leaf without losing the sole feed pane', () => {
    const tree = createDefaultSplitTree(['files']);
    const filesLeaf = collectTreeLeaves(tree).find((l) => l.panel === 'files')!;
    const feedLeaf = collectTreeLeaves(tree).find((l) => l.panel === 'feed')!;

    const switched = setPanePanel(tree, filesLeaf.id, 'terminal');
    assert.deepEqual(collectTreePanels(switched), ['feed', 'terminal']);

    // Cannot switch sole feed pane into preview
    const blockedFeedSwitch = setPanePanel(switched, feedLeaf.id, 'preview');
    assert.deepEqual(collectTreePanels(blockedFeedSwitch), ['feed', 'terminal']);
  });

  it('toggles panels from toolbar and updates split ratios cleanly', () => {
    let tree = createDefaultSplitTree([]);
    tree = togglePanelInSplitTree(tree, 'files');
    assert.deepEqual(collectTreePanels(tree), ['feed', 'files']);

    tree = togglePanelInSplitTree(tree, 'terminal');
    assert.deepEqual(collectTreePanels(tree), ['feed', 'files', 'terminal']);

    const splitId = (tree as SplitBranchNode).id;
    const resized = updateSplitRatio(tree, splitId, 0.72) as SplitBranchNode;
    assert.equal(resized.ratio, 0.72);

    tree = togglePanelInSplitTree(tree, 'files');
    assert.deepEqual(collectTreePanels(tree), ['feed', 'terminal']);
  });

  it('sanitizes persisted or malformed split trees and always recovers feed', () => {
    const recovered = sanitizeSplitTree({ type: 'leaf', id: 'only-files', panel: 'files' });
    assert.ok(collectTreePanels(recovered).includes('feed'));
    assert.ok(collectTreePanels(recovered).includes('files'));

    const fallback = sanitizeSplitTree('corrupt-json', ['plan']);
    assert.deepEqual(collectTreePanels(fallback), ['feed', 'plan']);
  });
});
