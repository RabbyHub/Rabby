import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { DARK_MODE_TYPE } from '@/constant';

let mockThemeMode: DARK_MODE_TYPE;

jest.mock('@/ui/store', () => ({
  useRabbyDispatch: jest.fn(),
  useRabbySelector: (selector: (state: unknown) => unknown) =>
    selector({ preference: { themeMode: mockThemeMode } }),
}));
// usePreference keeps the UI type it reads while it loads, which is before any
// statement of this file runs, so the factory creates it.
jest.mock('@/ui/utils', () => {
  const uiType = { isTab: false, isDesktop: false, isPop: true };
  return { getUiType: () => uiType };
});

import { useThemeMode } from '@/ui/hooks/usePreference';
import { getUiType } from '@/ui/utils';

const mockUiType = getUiType();

let systemDark = false;
let listeners: Array<(event: { matches: boolean }) => void> = [];
let root: Root;
let result: boolean;

const Probe = () => {
  result = useThemeMode().isDarkTheme;
  return null;
};

const renderTheme = (mode: DARK_MODE_TYPE, isDarkOnSystem: boolean) => {
  mockThemeMode = mode;
  systemDark = isDarkOnSystem;
  act(() => root.render(React.createElement(Probe)));
  return result;
};

describe('useThemeMode', () => {
  const originalDebug = process.env.DEBUG;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    delete process.env.DEBUG;
    listeners = [];
    mockUiType.isTab = false;
    window.location.hash = '';
    window.matchMedia = (() => ({
      matches: systemDark,
      addEventListener: (_: string, fn: typeof listeners[number]) =>
        listeners.push(fn),
      removeEventListener: (_: string, fn: typeof listeners[number]) => {
        listeners = listeners.filter((item) => item !== fn);
      },
    })) as any;
    root = createRoot(document.createElement('div'));
  });

  afterEach(() => {
    act(() => root.unmount());
    if (originalDebug !== undefined) process.env.DEBUG = originalDebug;
  });

  it.each([
    [DARK_MODE_TYPE.light, true, false],
    [DARK_MODE_TYPE.dark, false, true],
    [DARK_MODE_TYPE.system, true, true],
    [DARK_MODE_TYPE.system, false, false],
  ])('mode %s with system dark %s gives dark %s', (mode, system, expected) => {
    expect(renderTheme(mode, system)).toBe(expected);
  });

  it('follows system theme changes while open', () => {
    expect(renderTheme(DARK_MODE_TYPE.system, false)).toBe(false);
    act(() => listeners.forEach((fn) => fn({ matches: true })));
    expect(result).toBe(true);
    act(() => listeners.forEach((fn) => fn({ matches: false })));
    expect(result).toBe(false);
  });

  it.each([
    ['#/dex-swap?chain=eth', true],
    ['#/unlock', false],
  ])('keeps the tab dark mode allowlist for %s', (hash, expected) => {
    mockUiType.isTab = true;
    window.location.hash = hash;
    expect(renderTheme(DARK_MODE_TYPE.system, true)).toBe(expected);
  });
});
