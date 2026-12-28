import type { TooltipProps } from 'antd';
import { getParentPopupContainer } from '@/ui/utils/popupContainer';

/** Keeps a tooltip 16px clear of the window's left and right edges. */
export const APPROVAL_TOOLTIP_ALIGN: TooltipProps['align'] = {
  viewportOffset: [0, -16, 0, 16],
};

// A risk alert moves the button without resizing it. Anchor the tooltip to
// its row, or the drawer wrapper so the drawer body can't clip long messages.
const getSignButtonPopupContainer = (trigger: HTMLElement) =>
  trigger.closest<HTMLElement>('.gnosis-footer-bar .rabby-drawer-wrapper') ??
  getParentPopupContainer(trigger);

export const getSignButtonTooltipProps = (
  alwaysOpen?: boolean
): TooltipProps => ({
  classNames: { root: 'sign-tx-forbidden-tooltip pointer-events-auto' },
  // The drawer grows below the button, so measure from its top edge.
  align: { viewportOffset: [20, -20, -20, 20], dynamicInset: !alwaysOpen },
  getPopupContainer: alwaysOpen ? getSignButtonPopupContainer : undefined,
  // Below Popup / Modal (1000) so an open drawer covers the tooltip.
  zIndex: 999,
});
