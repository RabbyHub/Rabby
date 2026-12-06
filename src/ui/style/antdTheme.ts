import type { ConfigProviderProps, ThemeConfig } from 'antd';

/**
 * The antd theme for every React root and for antd's static methods.
 *
 * `zeroRuntime`: component styles come from `antd/dist/antd.css`, imported by
 * `ui/index.tsx`, and land in `@layer antd`, below the project's
 * `@layer legacy`. At runtime antd only writes the CSS variables of these tokens.
 *
 * The tokens keep antd v4's look (wireframe, 2px radius, v4 text colors) and
 * carry the values the project used to pass to antd v4's Less build.
 */
export const antdTheme: ThemeConfig = {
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
    Input: {
      colorBorder: '#fff',
      paddingBlockLG: 15,
      paddingInlineLG: 16,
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
};

/**
 * Props for every antd `ConfigProvider` root, and for antd's static methods
 * through `ConfigProvider.config({ holderRender })`.
 */
export const antdConfig: ConfigProviderProps = {
  theme: antdTheme,
  // antd 6 moves focus to the first button or input of a modal when it opens,
  // which shows its `:focus` style. antd 4 focused the dialog itself.
  modal: { focusable: { trap: false } },
};
