import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import eventBus from '@/eventBus';
import { initializeChainsStore } from '@/ui/state/chains';
import ChainList from '@/ui/views/ChainList';
import { CHAINS_ENUM } from '@/types/chain';
import type { Chain } from '@/types/chain';
import { BROADCAST_TO_UI_EVENTS } from '@/utils/broadcastToUI';
import { findChain } from '@/utils/chain';

const mockSnapshot = jest.fn();

jest.mock('@/ui/wallet', () => ({
  onWalletReconnect: jest.fn(),
  wallet: {
    getStorageSnapshot: (key: string) => mockSnapshot(key),
    setStorageItem: jest.fn(),
    getCustomTestnetLogos: jest.fn(),
    openapi: {},
  },
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_: string, { count }: { count: number }) => `${count} chains`,
  }),
}));
jest.mock('ui/component', () => ({
  PageHeader: ({ children }: any) => children,
}));
jest.mock('antd', () => ({ Tooltip: ({ children }: any) => children }));

const eth = findChain({ enum: CHAINS_ENUM.ETH }) as Chain;
const arc = { ...eth, id: 5042, enum: 'ARC', name: 'Arc' } as Chain;

test('an open chain list page follows a sync', async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  mockSnapshot.mockImplementation(async (key: string) => ({
    origin: 'background-1',
    revision: 1,
    state:
      key === 'chains'
        ? { mainnetList: [eth], testnetList: [] }
        : { selectedChain: CHAINS_ENUM.ETH },
  }));
  await initializeChainsStore();
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(createElement(ChainList)));
  expect(container.textContent).toBe('1 chains' + 'Ethereum');

  await act(async () => {
    eventBus.emit(BROADCAST_TO_UI_EVENTS.storeChanged, {
      bgStoreName: 'chains',
      changedKey: 'mainnetList',
      changedKeys: ['mainnetList'],
      partials: { mainnetList: [eth, arc] },
      origin: 'background-1',
      revision: 2,
    });
  });

  expect(container.textContent).toBe('2 chains' + 'Ethereum' + 'Arc');
  await act(async () => root.unmount());
});
