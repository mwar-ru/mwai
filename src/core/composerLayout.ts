import type { AppMode } from '../types/mwai';

export type ComposerPolicyVariant = 'none' | 'tabs' | 'compact';

export interface ComposerToolbarLayoutInput {
  containerWidth: number;
  mode: AppMode;
  hasAgentPolicy: boolean;
  hasProjectContextToggle: boolean;
  chatProjectContextEnabled: boolean;
}

export interface ComposerToolbarLayout {
  policyVariant: ComposerPolicyVariant;
  showProviderInline: boolean;
  compactEffortIconOnly: boolean;
  showFlagLabels: boolean;
  showThinkingUnsupportedLabel: boolean;
}

/**
 * Computes strictly non-wrapping single-row toolbar visibility flags from the
 * actual Composer pane width (measured via ResizeObserver, never viewport media
 * queries) so right-hand split tabs never break the row into two lines.
 */
export function resolveComposerToolbarLayout(
  input: ComposerToolbarLayoutInput,
): ComposerToolbarLayout {
  const width = Number.isFinite(input.containerWidth) ? Math.max(0, input.containerWidth) : 0;
  const showAgentPolicy = input.mode === 'agent' && input.hasAgentPolicy;

  if (showAgentPolicy) {
    // Budget estimates (single flex-nowrap row):
    // - 4-tab policy switcher: ~176px, compact policy select: ~80px
    // - Model picker (with provider): ~225px, (model only, truncatable): ~125px
    // - Effort select (with label): ~86px, (icon-only): ~48px
    // - 3 flags (with labels): ~302px, (icon-only): ~96px
    // - Gaps & padding slack: ~30px
    const policyVariant: ComposerPolicyVariant = width >= 640 ? 'tabs' : 'compact';
    const showFlagLabels = width >= 820;
    const showProviderInline = width >= 540;
    const compactEffortIconOnly = width < 440;
    const showThinkingUnsupportedLabel = width >= 720;

    return {
      policyVariant,
      showProviderInline,
      compactEffortIconOnly,
      showFlagLabels,
      showThinkingUnsupportedLabel,
    };
  }

  // Chat mode (no policy switcher, optional project-context toggle + linked project select)
  const flagLabelThreshold = input.hasProjectContextToggle
    ? input.chatProjectContextEnabled
      ? 920
      : 820
    : 680;
  const showFlagLabels = width >= flagLabelThreshold;
  const showProviderInline = width >= (input.chatProjectContextEnabled ? 600 : 480);
  const compactEffortIconOnly = width < (input.chatProjectContextEnabled ? 500 : 395);
  const showThinkingUnsupportedLabel = width >= 660;

  return {
    policyVariant: 'none',
    showProviderInline,
    compactEffortIconOnly,
    showFlagLabels,
    showThinkingUnsupportedLabel,
  };
}
