import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { MemoryRouter, Route, Switch } from 'react-router-dom';
import { useNewUserGuideStore } from '@/ui/state/newUserGuide';
import { BackupSeedPhrase } from '@/ui/views/NewUserImport/BackupSeedPhrase';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('antd', () => ({
  Button: ({ children }: React.PropsWithChildren) =>
    React.createElement('button', null, children),
  message: {},
}));
jest.mock('@/ui/component/NewUserImport', () => ({
  Card: ({ children }: React.PropsWithChildren) => children,
}));
jest.mock('@/ui/component/WordsMatrix', () => ({
  __esModule: true,
  default: ({ words }: { words: string[] }) => words.join(' '),
}));
jest.mock('@/ui/assets/component/icon-copy-cc.svg', () => ({
  ReactComponent: () => null,
}));
jest.mock('@/ui/utils', () => ({ useWallet: () => ({}) }));
jest.mock('@/ui/hooks/useScreenshotContextMenuVisible', () => ({
  useHideScreenshotContextMenu: () => {},
}));
jest.mock('@/ui/views/NewUserImport/PinGuideTips', () => ({
  PinGuideTips: () => null,
}));

describe('onboarding seed backup', () => {
  const backupPath = '/new-user/backup-seed-phrase';
  let root: Root;
  let container: HTMLDivElement;

  const renderBackup = () => {
    act(() => {
      root.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: [backupPath] },
          React.createElement(
            Switch,
            null,
            React.createElement(Route, {
              path: backupPath,
              component: BackupSeedPhrase,
            }),
            React.createElement(Route, {
              exact: true,
              path: '/',
              render: () => 'Wallet entry',
            })
          )
        )
      );
    });
  };

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    useNewUserGuideStore.getState().clearStore();
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  });

  test('returns to the wallet entry when the onboarding cache is empty', () => {
    renderBackup();

    expect(container.textContent).toBe('Wallet entry');
    expect(container.querySelector('button')).toBeNull();
  });

  test('shows the backup while the cache exists and exits when the cache is cleared', () => {
    const guide = useNewUserGuideStore.getState();
    guide.setSeedPhrase(
      'onboarding placeholder',
      '',
      guide.seedPhraseGeneration
    );
    renderBackup();

    expect(container.textContent).toContain('onboarding placeholder');
    expect(container.querySelector('button')).not.toBeNull();

    act(() => guide.clearSeedPhrase());

    expect(container.textContent).toBe('Wallet entry');
    expect(container.querySelector('button')).toBeNull();
  });
});
