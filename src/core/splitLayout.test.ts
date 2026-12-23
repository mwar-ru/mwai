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
  getDefaultSplitTreeForTier,
  getMinSubtreeSize,
  getWorkspaceWidthTier,
  MIN_FEED_HEIGHT_PX,
  MIN_FEED_WIDTH_PX,
  MIN_FIRST_COLUMN_WORKSPACE_WIDTH_PX,
  MIN_PANE_HEIGHT_PX,
  MIN_PANE_WIDTH_PX,
  sanitizeLayoutPresetsByTier,
  sanitizeSplitTree,
  setPanePanel,
  splitPaneNode,
  SPLITTER_SIZE_PX,
  togglePanelInSplitTree,
  toggleWorkspacePaneInSplitTree,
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
      git: false,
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
    const narrowChat = computeAvailableWorkspaceWidth(1040, true, 460);
    assert.equal(narrowChat, 580);
    assert.equal(canEnableSplitWorkspace(narrowChat), false);

    const unpinnedChat = computeAvailableWorkspaceWidth(1040, false, 460);
    assert.equal(unpinnedChat, 1040);
    assert.equal(canEnableSplitWorkspace(unpinnedChat), true);

    const compactWindow = computeAvailableWorkspaceWidth(640, true, 248);
    assert.equal(compactWindow, 640);
    assert.equal(canEnableSplitWorkspace(compactWindow), true);

    assert.equal(canEnableSplitWorkspace(480), false);
    assert.equal(
      MIN_FIRST_COLUMN_WORKSPACE_WIDTH_PX,
      MIN_FEED_WIDTH_PX + MIN_PANE_WIDTH_PX + SPLITTER_SIZE_PX,
    );
  });

  it('allows closing any pane (including feed) as long as at least one pane remains', () => {
    let tree = createDefaultSplitTree(['files']);
    const feedLeaf = collectTreeLeaves(tree).find((l) => l.panel === 'feed')!;

    // Closing feed leaves files as the sole remaining pane
    const afterCloseFeed = closePaneNode(tree, feedLeaf.id);
    assert.equal(countTreeLeaves(afterCloseFeed), 1);
    assert.deepEqual(collectTreePanels(afterCloseFeed), ['files']);

    // Cannot close the very last pane
    const afterTryCloseLast = closePaneNode(afterCloseFeed, collectTreeLeaves(afterCloseFeed)[0].id);
    assert.equal(countTreeLeaves(afterTryCloseLast), 1);

    // Reopening feed brings it back cleanly
    const reopened = toggleWorkspacePaneInSplitTree(afterCloseFeed, 'feed');
    assert.deepEqual(collectTreePanels(reopened), ['feed', 'files']);
  });

  it('allows switching any leaf pane type including feed and supports git panel', () => {
    const tree = createDefaultSplitTree(['files']);
    const filesLeaf = collectTreeLeaves(tree).find((l) => l.panel === 'files')!;
    const feedLeaf = collectTreeLeaves(tree).find((l) => l.panel === 'feed')!;

    const switched = setPanePanel(tree, filesLeaf.id, 'git');
    assert.deepEqual(collectTreePanels(switched), ['feed', 'git']);

    const feedSwitched = setPanePanel(switched, feedLeaf.id, 'preview');
    assert.deepEqual(collectTreePanels(feedSwitched), ['preview', 'git']);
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

  it('sanitizes persisted split trees without forcibly injecting feed and supports width tiers', () => {
    const onlyFiles = sanitizeSplitTree({ type: 'leaf', id: 'only-files', panel: 'files' });
    assert.deepEqual(collectTreePanels(onlyFiles), ['files']);

    const fallback = sanitizeSplitTree('corrupt-json', ['plan']);
    assert.deepEqual(collectTreePanels(fallback), ['feed', 'plan']);

    assert.equal(getWorkspaceWidthTier(480), 'cols1');
    assert.equal(getWorkspaceWidthTier(720), 'cols2');
    assert.equal(getWorkspaceWidthTier(1180), 'cols3');
    assert.equal(getWorkspaceWidthTier(1600), 'cols4');

    const presets = sanitizeLayoutPresetsByTier({
      cols1: { type: 'leaf', id: 'c1', panel: 'feed' },
      cols3: getDefaultSplitTreeForTier('cols3'),
      invalidTier: { type: 'leaf', id: 'bad', panel: 'files' },
    });
    assert.deepEqual(collectTreePanels(presets.cols1!), ['feed']);
    assert.ok(collectTreePanels(presets.cols3!).includes('terminal'));
    assert.equal((presets as Record<string, unknown>).invalidTier, undefined);
  });
});
