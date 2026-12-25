import React from 'react';
import { ConfigProvider, theme } from 'antd';
import type { ConfigProviderProps } from 'antd';

/**
 * Values from ./tokens.css. antd computes other colors from some of them in
 * JS, so they are literal values, never `var(--term-*)`: keep them in step
 * with tokens.css.
 */
const TERM = {
  brandDefault: '#4c65ff',
  brand1: '#4c65ff1f',
  brand2: '#4c65ff40',
  title1: '#eef2fb',
  textBody: '#c1c6de',
  textFoot: '#6e738c',
  textSec: '#525569',
  textInfo: '#353845',
  bg1: '#18181c',
  cardBgLarge: '#e8ebf808',
  cardBgSmall: '#e8ebf80d',
  cardBgInput: '#0000001a',
  lineCardLg: '#8ba1fe0d',
  lineCardSm: '#8ba1fe1a',
  line: '#8ba1fe1a',
  redDefault: '#ff453a',
  orangeDefault: '#ff9f0a',
  greenDefault: '#58c669',
  fontFamily:
    "'SF Pro Rounded', ui-rounded, -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Roboto, sans-serif",
};

// The terminal's own panels (the address switcher's list) put
// --term-card-bg-medium over --term-bg-1. antd's popups need one opaque
// color, so this is that pair flattened.
const ELEVATED_BG = '#202025';

// Those panels have a --term-line-card-sm border and no shadow. antd gives
// popups and modals a shadow instead of a border, so the shadow draws the
// border.
const PANEL_OUTLINE = `0 0 0 1px ${TERM.lineCardSm}`;

// antd's dark algorithm also darkens the seed colors (#4c65ff becomes
// #4459dc), and a token cannot set them back afterwards. The spec's colors
// are already meant for a dark page, so they are kept; the shades antd derives
// from them (hover, active, backgrounds) still come from the dark algorithm.
const darkAlgorithm: typeof theme.darkAlgorithm = (seed, map) => ({
  ...theme.darkAlgorithm(seed, map),
  colorPrimary: seed.colorPrimary,
  colorInfo: seed.colorInfo,
  colorLink: seed.colorLink,
  colorSuccess: seed.colorSuccess,
  colorWarning: seed.colorWarning,
  colorError: seed.colorError,
});

const terminalAntdConfig: ConfigProviderProps = {
  theme: {
    // As in the popup's theme (src/ui/style/antdTheme.ts): component styles
    // come from antd/dist/antd.css, built without hashed class names, and at
    // runtime antd only writes the CSS variables of these tokens.
    zeroRuntime: true,
    hashed: false,
    algorithm: darkAlgorithm,
    token: {
      colorPrimary: TERM.brandDefault,
      colorInfo: TERM.brandDefault,
      colorLink: TERM.brandDefault,
      colorSuccess: TERM.greenDefault,
      colorWarning: TERM.orangeDefault,
      colorError: TERM.redDefault,

      colorBgBase: TERM.bg1,
      colorTextBase: TERM.title1,
      colorBgLayout: TERM.bg1,
      // Inputs, selects, checkboxes: the spec's input background.
      colorBgContainer: TERM.cardBgInput,
      colorBgElevated: ELEVATED_BG,
      colorBgSpotlight: ELEVATED_BG,

      colorText: TERM.title1,
      colorTextHeading: TERM.title1,
      colorTextSecondary: TERM.textBody,
      colorTextTertiary: TERM.textFoot,
      colorTextDescription: TERM.textFoot,
      colorTextQuaternary: TERM.textSec,
      colorTextDisabled: TERM.textSec,
      colorTextPlaceholder: TERM.textInfo,

      colorBorder: TERM.lineCardSm,
      colorBorderSecondary: TERM.lineCardLg,
      colorSplit: TERM.line,

      controlItemBgHover: TERM.cardBgSmall,
      controlItemBgActive: TERM.brand1,
      controlItemBgActiveHover: TERM.brand2,

      boxShadow: PANEL_OUTLINE,
      boxShadowSecondary: PANEL_OUTLINE,

      fontFamily: TERM.fontFamily,
      fontSize: 14,
      lineHeight: 18 / 14,
      fontSizeSM: 12,
      lineHeightSM: 16 / 12,
      fontSizeLG: 16,
      lineHeightLG: 20 / 16,
      fontWeightStrong: 500,

      // Small elements; cards, modals and popups use the LG radius.
      borderRadius: 8,
      borderRadiusLG: 12,
    },
    components: {
      // A default button looks like the header's Deposit button.
      Button: {
        fontWeight: 700,
        primaryShadow: 'none',
        defaultShadow: 'none',
        dangerShadow: 'none',
        defaultBg: TERM.cardBgSmall,
        defaultBorderColor: TERM.cardBgSmall,
        defaultColor: TERM.textBody,
        defaultHoverBg: TERM.cardBgSmall,
        defaultHoverBorderColor: TERM.lineCardSm,
        defaultHoverColor: TERM.textBody,
        defaultActiveBg: TERM.cardBgSmall,
        defaultActiveBorderColor: TERM.lineCardSm,
        defaultActiveColor: TERM.textBody,
      },
      Card: {
        colorBgContainer: TERM.cardBgLarge,
        colorBorderSecondary: TERM.lineCardLg,
        bodyPadding: 16,
      },
      // Tables sit on a card, so they take its background.
      Table: {
        colorBgContainer: 'transparent',
        headerBg: 'transparent',
        headerColor: TERM.textFoot,
        rowHoverBg: TERM.cardBgSmall,
      },
    },
  },
  // antd-overwrite.css pads `.ant-modal-body` as antd 4 did, inside antd 6's
  // padded container, which indents the body 16px past the title.
  modal: { classNames: { body: 'p-0' } },
};

/**
 * antd's `ConfigProvider` for the terminal page and for antd's static methods
 * (`message`, `Modal.confirm`): the design's colors, type and radii.
 *
 * Unlike the popup's provider, it puts no `rabby-*` slot classes on antd's
 * parts. antd-overwrite.css styles those classes with the popup's look, and
 * the project's CSS outranks antd's, so they would override this theme. To
 * style part of an antd component here, use the component's `classNames`
 * prop. The rules in antd-overwrite.css on antd's own class names
 * (`.ant-modal-body`, `.ant-form-item`) still apply.
 */
export const TerminalAntdProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => <ConfigProvider {...terminalAntdConfig}>{children}</ConfigProvider>;
