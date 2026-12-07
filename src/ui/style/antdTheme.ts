import type { ConfigProviderProps, ThemeConfig } from 'antd';
// Relative import: theme-colors is a .js file and the `@/*` alias only
// resolves .ts/.tsx.
import { themeColors } from '../../constant/theme-colors';

type Palette = typeof themeColors.light;

export type AntdThemeName = keyof typeof themeColors;

/**
 * The antd theme of one Rabby theme, for every React root and for antd's static
 * methods (`AntdProvider`).
 *
 * `zeroRuntime`: component styles come from `antd/dist/antd.css`, imported by
 * `ui/index.tsx`, and land in `@layer antd`, below the project's
 * `@layer legacy`. At runtime antd only writes the CSS variables of these tokens.
 *
 * The tokens keep antd v4's look (wireframe, 2px radius, v4 text colors) and
 * carry the values the project used to pass to antd v4's Less build. Colors
 * that differ between the light and dark themes come from `theme-colors.js`,
 * the palette of the `--r-*` variables. They must be literal values, never
 * `var(--r-*)`: antd derives other colors from some tokens in JS, and a `var()`
 * there yields a wrong color without an error.
 *
 * Under `components`, set only tokens of that component (`Modal.titleColor`).
 * antd writes a global token set there (`Modal.colorIcon`) as the global CSS
 * variable on the component's root, so every antd component inside it gets the
 * value too.
 */
const makeAntdTheme = (palette: Palette): ThemeConfig => ({
  zeroRuntime: true,
  hashed: false,
  token: {
    wireframe: true,
    borderRadius: 2,
    colorPrimary: '#4c65ff',
    colorInfo: '#4c65ff',
    colorError: '#f24822',
    colorText: 'rgba(0, 0, 0, 0.85)',
    colorTextSecondary: 'rgba(0, 0, 0, 0.45)',
    colorTextTertiary: 'rgba(0, 0, 0, 0.45)',
    // antd 4's opaque gray. antd 6's rgba(0, 0, 0, 0.25) disappears on the
    // dark theme's backgrounds.
    colorTextPlaceholder: '#bfbfbf',
    fontSizeLG: 14,
    controlOutlineWidth: 0,
  },
  components: {
    Button: {
      fontWeight: 500,
      contentFontSizeLG: 15,
      controlHeightLG: 44,
      paddingInlineLG: 13,
      defaultShadow: 'none',
      primaryShadow: 'none',
      dangerShadow: 'none',
      defaultColor: '#fff',
      defaultBg: '#b4bdcc',
      defaultBorderColor: '#b4bdcc',
      // `<Button ghost>` replaces v4's `type="ghost"`, which had dark text.
      defaultGhostColor: 'rgba(0, 0, 0, 0.85)',
      defaultGhostBorderColor: '#d9d9d9',
      colorTextDisabled: '#fff',
      colorBgContainerDisabled: '#e5e9ef',
      colorBorderDisabled: '#e5e9ef',
    },
    Form: {
      itemMarginBottom: 32,
    },
    Input: {
      colorBorder: '#fff',
      paddingBlockLG: 15,
      paddingInlineLG: 16,
    },
    Message: {
      contentBg: 'rgba(45, 48, 51, 0.95)',
      contentPadding: '8px 12px',
    },
    Modal: {
      headerBg: palette['neutral-bg-2'],
      contentBg: palette['neutral-bg-2'],
      titleColor: palette['neutral-title-1'],
      titleFontSize: 20,
      titleLineHeight: 23 / 20,
    },
    // antd 4's light grays, which show on both themes. antd 6's rgba(0, 0, 0,
    // 0.06) and rgba(0, 0, 0, 0.15) disappear on the dark theme's backgrounds.
    // antd-overwrite.css doubles them for active Skeleton.Input and siblings.
    Skeleton: {
      gradientFromColor: 'rgba(190, 190, 190, 0.2)',
      gradientToColor: 'rgba(129, 129, 129, 0.24)',
    },
    Switch: {
      trackMinWidth: 32,
      trackHeight: 16,
      handleSize: 12,
      // antd derives these from its default 18px handle, which makes the
      // track 33px wide; these are the values for a 12px handle.
      innerMinMargin: 6,
      innerMaxMargin: 18,
    },
  },
});

// Every Drawer gets these classes on its slots, so the project's CSS selects
// them instead of antd's internal `.ant-drawer-*` class names.
const DRAWER_CLASS_NAMES = {
  wrapper: 'rabby-drawer-wrapper',
  mask: 'rabby-drawer-mask',
  section: 'rabby-drawer-section',
  header: 'rabby-drawer-header',
  title: 'rabby-drawer-title',
  extra: 'rabby-drawer-extra',
  close: 'rabby-drawer-close',
  body: 'rabby-drawer-body',
  footer: 'rabby-drawer-footer',
};

// The same for every Modal. No `body`: a confirm dialog (`Modal.confirm`,
// `Modal.info`, ...) puts the body class on `.ant-modal-confirm-content`, not
// on its `.ant-modal-body`, so rules for the body keep antd's class.
const MODAL_CLASS_NAMES = {
  wrapper: 'rabby-modal-wrapper',
  mask: 'rabby-modal-mask',
  container: 'rabby-modal-container',
  header: 'rabby-modal-header',
  title: 'rabby-modal-title',
  close: 'rabby-modal-close',
  footer: 'rabby-modal-footer',
};

const makeAntdConfig = (palette: Palette): ConfigProviderProps => ({
  theme: makeAntdTheme(palette),
  // antd 6 moves focus to the first button or input of a modal when it opens,
  // which shows its `:focus` style. antd 4 focused the dialog itself.
  modal: { focusable: { trap: false }, classNames: MODAL_CLASS_NAMES },
  drawer: { classNames: DRAWER_CLASS_NAMES },
});

/** Props for antd's `ConfigProvider`, per Rabby theme. */
export const antdConfigs: Record<AntdThemeName, ConfigProviderProps> = {
  light: makeAntdConfig(themeColors.light),
  dark: makeAntdConfig(themeColors.dark),
};
