import React, { useSyncExternalStore } from 'react';
import { ConfigProvider } from 'antd';
import { antdConfigs, AntdThemeName } from './antdTheme';

const subscribe = (onChange: () => void) => {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class'],
  });
  return () => observer.disconnect();
};

const getThemeName = (): AntdThemeName =>
  document.documentElement.classList.contains('dark') ? 'dark' : 'light';

/**
 * antd's `ConfigProvider` for every React root and for antd's static methods.
 * It follows `html.dark`, the class that switches the `--r-*` palette, so antd
 * also follows the pages that force the light theme.
 */
export const AntdProvider = ({ children }: { children: React.ReactNode }) => {
  const themeName = useSyncExternalStore(subscribe, getThemeName);
  return (
    <ConfigProvider {...antdConfigs[themeName]}>{children}</ConfigProvider>
  );
};
