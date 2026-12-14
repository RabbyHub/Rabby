import type { TooltipProps } from 'antd';

/** Keeps a tooltip 16px clear of the window's left and right edges. */
export const APPROVAL_TOOLTIP_ALIGN: TooltipProps['align'] = {
  viewportOffset: [0, -16, 0, 16],
};

/** Keeps the sign button's tooltip 20px clear of every window edge. */
export const SIGN_BUTTON_TOOLTIP_ALIGN: TooltipProps['align'] = {
  viewportOffset: [20, -20, -20, 20],
};
