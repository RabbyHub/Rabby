import React, { act, createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import Staking from '@/ui/views/Staking';
import type { StakingPool } from '@/ui/views/Staking/types';

const mockUseStakingPools = jest.fn();
const mockProtocolIconChip = jest.fn();
const mockFilters = { protocols: [], chains: [] };

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('@/ui/component', () => ({
  PageHeader: ({ children }: { children?: React.ReactNode }) =>
    jest.requireActual('react').createElement('header', null, children),
  Popup: () => null,
}));

jest.mock('@/ui/store', () => ({
  useRabbySelector: () => ({
    address: '0x1111111111111111111111111111111111111111',
  }),
}));

jest.mock('@/ui/views/Staking/hooks/useStakingFilters', () => ({
  useStakingFilters: () => ({
    data: mockFilters,
    loading: false,
    error: undefined,
  }),
}));

jest.mock('@/ui/views/Staking/hooks/useStakingPools', () => ({
  useStakingPools: (params: unknown) => mockUseStakingPools(params),
}));

jest.mock('@/ui/views/Staking/components/PoolVisuals', () => ({
  PoolTypeTag: () => null,
  ProtocolIconChip: () => {
    mockProtocolIconChip();
    return null;
  },
  ProtocolLogo: () => null,
  TokenLogos: () => null,
}));

const pool = {
  id: 'pool-a',
  display_name: 'Pool A',
  protocol: { id: 'protocol-a' },
  tokens: { supplies: [], rewards: [] },
  tags: [],
  tvl: 0,
  apr: 0,
  metricLabel: 'APY',
  is_holding: false,
  userPositionIndexes: [],
  type: 'erc4626',
  chain_id: 'eth',
} as StakingPool;

describe('staking holding switch rendering', () => {
  let root: Root;
  let container: HTMLDivElement;
  const previousActEnvironment = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;

  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: jest.fn(() => ({
        matches: false,
        addListener: jest.fn(),
        removeListener: jest.fn(),
      })),
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseStakingPools.mockReturnValue({
      data: { pools: [pool] },
      loading: false,
      error: undefined,
      refresh: jest.fn(),
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  afterAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  });

  it('updates the switch and filter without rendering unchanged pool cards', async () => {
    await act(async () => {
      root.render(createElement(MemoryRouter, null, createElement(Staking)));
    });

    const getSwitch = () =>
      container.querySelector<HTMLButtonElement>('button[role="switch"]')!;
    const getLastPoolParams = () =>
      mockUseStakingPools.mock.calls[
        mockUseStakingPools.mock.calls.length - 1
      ][0];

    expect(getSwitch().getAttribute('aria-checked')).toBe('false');
    expect(mockProtocolIconChip).toHaveBeenCalledTimes(1);
    expect(getLastPoolParams()).toEqual(
      expect.objectContaining({ myHoldingOnly: false })
    );

    await act(async () => {
      getSwitch().click();
    });

    expect(getSwitch().getAttribute('aria-checked')).toBe('true');
    expect(getLastPoolParams()).toEqual(
      expect.objectContaining({ myHoldingOnly: true })
    );
    expect(mockProtocolIconChip).toHaveBeenCalledTimes(1);

    await act(async () => {
      getSwitch().click();
    });

    expect(getSwitch().getAttribute('aria-checked')).toBe('false');
    expect(getLastPoolParams()).toEqual(
      expect.objectContaining({ myHoldingOnly: false })
    );
    expect(mockProtocolIconChip).toHaveBeenCalledTimes(1);
  });
});
