import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveComposerToolbarLayout } from './composerLayout';

function estimateMinRowWidth(params: {
  mode: 'chat' | 'agent';
  hasAgentPolicy: boolean;
  hasProjectContextToggle: boolean;
  chatProjectContextEnabled: boolean;
  layout: ReturnType<typeof resolveComposerToolbarLayout>;
}): number {
  const { layout } = params;
  let total = 24; // flex gaps
  if (layout.policyVariant === 'tabs') total += 174;
  else if (layout.policyVariant === 'compact') total += 76;

  // Model picker minimum (model truncates gracefully when narrow)
  total += layout.showProviderInline ? 215 : 112;

  // Effort select
  total += layout.compactEffortIconOnly ? 46 : 84;

  // Right flags (3 core flags + optional chat project context)
  if (layout.showFlagLabels) {
    total += 296;
    if (params.mode === 'chat' && params.hasProjectContextToggle) {
      total += 126;
    }
  } else {
    total += 92;
    if (params.mode === 'chat' && params.hasProjectContextToggle) {
      total += 32;
    }
  }
  if (params.mode === 'chat' && params.hasProjectContextToggle && params.chatProjectContextEnabled) {
    total += 120;
  }
  return total;
}

test('Agent Composer toolbar always keeps policy visible and fits on 1 row across all pane widths', () => {
  for (const width of [340, 390, 440, 480, 540, 620, 640, 720, 820, 900, 1200]) {
    const layout = resolveComposerToolbarLayout({
      containerWidth: width,
      mode: 'agent',
      hasAgentPolicy: true,
      hasProjectContextToggle: false,
      chatProjectContextEnabled: false,
    });
    assert.notEqual(layout.policyVariant, 'none', `policy must remain visible at ${width}px`);
    const est = estimateMinRowWidth({
      mode: 'agent',
      hasAgentPolicy: true,
      hasProjectContextToggle: false,
      chatProjectContextEnabled: false,
      layout,
    });
    assert.ok(
      est <= width + 12,
      `Estimated row width ${est}px exceeds container ${width}px (layout=${JSON.stringify(layout)})`,
    );
  }
});

test('Agent Composer uses compact policy below 640px, 4-tab policy at 640px+, and full flag labels at 820px+', () => {
  const narrow = resolveComposerToolbarLayout({
    containerWidth: 460,
    mode: 'agent',
    hasAgentPolicy: true,
    hasProjectContextToggle: false,
    chatProjectContextEnabled: false,
  });
  assert.equal(narrow.policyVariant, 'compact');
  assert.equal(narrow.showProviderInline, false);
  assert.equal(narrow.showFlagLabels, false);

  const medium = resolveComposerToolbarLayout({
    containerWidth: 680,
    mode: 'agent',
    hasAgentPolicy: true,
    hasProjectContextToggle: false,
    chatProjectContextEnabled: false,
  });
  assert.equal(medium.policyVariant, 'tabs');
  assert.equal(medium.showProviderInline, true);
  assert.equal(medium.showFlagLabels, false);

  const wide = resolveComposerToolbarLayout({
    containerWidth: 860,
    mode: 'agent',
    hasAgentPolicy: true,
    hasProjectContextToggle: false,
    chatProjectContextEnabled: false,
  });
  assert.equal(wide.policyVariant, 'tabs');
  assert.equal(wide.showProviderInline, true);
  assert.equal(wide.showFlagLabels, true);
});

test('Chat Composer adapts cleanly when project context toggle and dropdown are active', () => {
  const narrowChat = resolveComposerToolbarLayout({
    containerWidth: 520,
    mode: 'chat',
    hasAgentPolicy: false,
    hasProjectContextToggle: true,
    chatProjectContextEnabled: true,
  });
  assert.equal(narrowChat.policyVariant, 'none');
  assert.equal(narrowChat.showFlagLabels, false);
  assert.equal(narrowChat.showProviderInline, false);

  const wideChat = resolveComposerToolbarLayout({
    containerWidth: 860,
    mode: 'chat',
    hasAgentPolicy: false,
    hasProjectContextToggle: true,
    chatProjectContextEnabled: false,
  });
  assert.equal(wideChat.showFlagLabels, true);
  assert.equal(wideChat.showProviderInline, true);
});
