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

// The input, its prefix, suffix and clear icon, shared by every Input variant.
// TextArea's textarea gets the input's class because antd gives it `.ant-input`
// too.
const INPUT_CLASS_NAMES = {
  input: 'rabby-input-input',
  prefix: 'rabby-input-prefix',
  suffix: 'rabby-input-suffix',
  clear: 'rabby-input-clear',
};

/**
 * Classes every antd component of these kinds gets on its semantic slots,
 * keyed like ConfigProvider's props. The project's CSS selects them instead of
 * antd's `.ant-*` class names, which antd can rename between versions.
 *
 * A slot is listed only when its class lands on exactly the elements that carry
 * one antd class. Not listed:
 * - Modal's `body`: a confirm dialog (`Modal.confirm`, `Modal.info`, ...) puts
 *   the body class on `.ant-modal-confirm-content`, not on its `.ant-modal-body`.
 * - Input's `root`: it is the affix wrapper, the group wrapper or the bare
 *   `<input>`, depending on the props.
 *
 * A nested ConfigProvider that sets one of these keys replaces the whole entry,
 * so it must merge these classes into its own (`mergeSlotClassNames`).
 */
export const SLOT_CLASS_NAMES = {
  badge: { root: 'rabby-badge-root', indicator: 'rabby-badge-indicator' },
  button: { root: 'rabby-button-root' },
  checkbox: { icon: 'rabby-checkbox-icon' },
  drawer: {
    wrapper: 'rabby-drawer-wrapper',
    mask: 'rabby-drawer-mask',
    section: 'rabby-drawer-section',
    header: 'rabby-drawer-header',
    title: 'rabby-drawer-title',
    extra: 'rabby-drawer-extra',
    close: 'rabby-drawer-close',
    body: 'rabby-drawer-body',
    footer: 'rabby-drawer-footer',
  },
  dropdown: { root: 'rabby-dropdown-root' },
  empty: {
    image: 'rabby-empty-image',
    description: 'rabby-empty-description',
  },
  form: {
    root: 'rabby-form-root',
    content: 'rabby-form-content',
    help: 'rabby-form-help',
    extra: 'rabby-form-extra',
  },
  image: { root: 'rabby-image-root' },
  input: INPUT_CLASS_NAMES,
  inputPassword: INPUT_CLASS_NAMES,
  inputSearch: INPUT_CLASS_NAMES,
  textArea: {
    textarea: INPUT_CLASS_NAMES.input,
    clear: INPUT_CLASS_NAMES.clear,
  },
  inputNumber: {
    root: 'rabby-input-number-root',
    input: 'rabby-input-number-input',
  },
  // Every Menu, including the one a Dropdown renders for its `menu` prop and
  // the ones the project returns from `popupRender`. Dropdown's own menu slots
  // only reach the first.
  menu: {
    root: 'rabby-menu-root',
    list: 'rabby-menu-list',
    item: 'rabby-menu-item',
    itemTitle: 'rabby-menu-item-title',
    itemContent: 'rabby-menu-item-content',
  },
  message: {
    list: 'rabby-message-list',
    root: 'rabby-message-root',
    wrapper: 'rabby-message-wrapper',
    icon: 'rabby-message-icon',
    title: 'rabby-message-title',
  },
  modal: {
    wrapper: 'rabby-modal-wrapper',
    mask: 'rabby-modal-mask',
    container: 'rabby-modal-container',
    header: 'rabby-modal-header',
    title: 'rabby-modal-title',
    close: 'rabby-modal-close',
    footer: 'rabby-modal-footer',
  },
  popover: {
    root: 'rabby-popover-root',
    container: 'rabby-popover-container',
    arrow: 'rabby-popover-arrow',
    content: 'rabby-popover-content',
  },
  select: {
    root: 'rabby-select-root',
    content: 'rabby-select-content',
    suffix: 'rabby-select-suffix',
  },
  slider: {
    root: 'rabby-slider-root',
    rail: 'rabby-slider-rail',
    track: 'rabby-slider-track',
    handle: 'rabby-slider-handle',
  },
  spin: {
    root: 'rabby-spin-root',
    section: 'rabby-spin-section',
    description: 'rabby-spin-description',
    container: 'rabby-spin-container',
  },
  switch: { root: 'rabby-switch-root', indicator: 'rabby-switch-indicator' },
  table: {
    root: 'rabby-table-root',
    section: 'rabby-table-section',
    header: { wrapper: 'rabby-table-header-wrapper' },
    body: { wrapper: 'rabby-table-body-wrapper' },
  },
  tabs: {
    root: 'rabby-tabs-root',
    header: 'rabby-tabs-header',
    item: 'rabby-tabs-item',
    body: 'rabby-tabs-body',
    content: 'rabby-tabs-content',
  },
  tooltip: {
    root: 'rabby-tooltip-root',
    container: 'rabby-tooltip-container',
    arrow: 'rabby-tooltip-arrow',
  },
};

/**
 * For a nested ConfigProvider around a component that sets its own
 * `prefixCls` to stay out of antd's and the project's styles. It drops that
 * component's slot classes too, which the project's rules select
 * (`<ConfigProvider input={NO_SLOT_CLASSES}>`).
 */
export const NO_SLOT_CLASSES = {};

type SlotClassNames = { [slot: string]: string | SlotClassNames };

/** `global`'s classes plus `local`'s, slot by slot. */
export const mergeSlotClassNames = <T extends SlotClassNames>(
  global: SlotClassNames,
  local: T
): T => {
  const out: SlotClassNames = { ...global };
  for (const [slot, value] of Object.entries(local)) {
    const base = out[slot];
    out[slot] =
      typeof value === 'string'
        ? [base, value].filter(Boolean).join(' ')
        : mergeSlotClassNames(
            typeof base === 'object' ? base : {},
            value as SlotClassNames
          );
  }
  return out as T;
};

const S = SLOT_CLASS_NAMES;

/**
 * A primary Button's root also gets `rabby-button-primary`, for the project's
 * rules to select instead of `.ant-btn-primary`. antd sets that class from the
 * resolved `type` it passes here, and keeps it only for code written for antd
 * 5.20 and earlier.
 */
const PRIMARY_BUTTON_CLASS_NAMES = {
  root: `${S.button.root} rabby-button-primary`,
};

const makeAntdConfig = (palette: Palette): ConfigProviderProps => ({
  theme: makeAntdTheme(palette),
  badge: { classNames: S.badge },
  button: {
    classNames: ({ props }) =>
      props.type === 'primary' ? PRIMARY_BUTTON_CLASS_NAMES : S.button,
  },
  checkbox: { classNames: S.checkbox },
  drawer: { classNames: S.drawer },
  dropdown: { classNames: S.dropdown },
  empty: { classNames: S.empty },
  form: { classNames: S.form },
  image: { classNames: S.image },
  input: { classNames: S.input },
  inputPassword: { classNames: S.inputPassword },
  inputSearch: { classNames: S.inputSearch },
  textArea: { classNames: S.textArea },
  inputNumber: { classNames: S.inputNumber },
  menu: { classNames: S.menu },
  message: { classNames: S.message },
  // antd 6 moves focus to the first button or input of a modal when it opens,
  // which shows its `:focus` style. antd 4 focused the dialog itself.
  modal: { classNames: S.modal, focusable: { trap: false } },
  popover: { classNames: S.popover },
  select: { classNames: S.select },
  slider: { classNames: S.slider },
  spin: { classNames: S.spin },
  switch: { classNames: S.switch },
  table: { classNames: S.table },
  tabs: { classNames: S.tabs },
  tooltip: { classNames: S.tooltip },
});

/** Props for antd's `ConfigProvider`, per Rabby theme. */
export const antdConfigs: Record<AntdThemeName, ConfigProviderProps> = {
  light: makeAntdConfig(themeColors.light),
  dark: makeAntdConfig(themeColors.dark),
};
