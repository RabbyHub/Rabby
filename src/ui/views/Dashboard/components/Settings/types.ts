import type React from 'react';
import type { ThemeIconType } from 'consts';

export type SettingItem = {
  leftIcon: ThemeIconType;
  leftIconClassName?: string;
  leftIconStyle?: React.CSSProperties;
  className?: string;
  content: React.ReactNode;
  description?: React.ReactNode;
  /** Defaults to the right arrow when omitted. */
  rightIcon?: React.ReactNode;
  onClick?: (...args: any[]) => any;
};

export type SettingGroup = {
  label: string;
  items: SettingItem[];
};

/**
 * Panels that slide over the settings list. Each one has its own independent
 * open flag (see `useSettingsPanels`).
 */
export type SettingsPanelKey =
  | 'ecosystem'
  | 'connectedDapps'
  | 'dappAccount'
  | 'openApi'
  | 'resetAccount'
  | 'autoLock'
  | 'lang'
  | 'currency'
  | 'themeMode';

export type OpenSettingsPanel = (key: SettingsPanelKey) => void;
