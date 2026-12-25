import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';

const mockApprovalStatus = jest.fn();
const mockWallet = {
  openapi: { approvalStatus: mockApprovalStatus },
  openInDesktop: jest.fn(),
  updateDashboardPanelOrder: jest.fn(),
};
const mockState = {
  account: { currentAccount: { address: '0xaccount', type: 'HD Key Tree' } },
  preference: { dashboardPanelOrder: ['approvals'], hiddenBalance: false },
};
const mockDispatch = { preference: { setField: jest.fn() } };

jest.mock('react-i18next', () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});
jest.mock('react-router', () => ({ useNavigate: () => jest.fn() }));
jest.mock('antd', () => ({
  Badge: ({ count, children }: any) => [
    require('react').createElement('i', { key: 'count' }, count),
    require('react').createElement('span', { key: 'icon' }, children),
  ],
  Tooltip: ({ children }: any) => children,
}));
jest.mock('ui/utils', () => ({
  openInTab: jest.fn(),
  openInternalPageInTab: jest.fn(),
  useWallet: () => mockWallet,
}));
jest.mock('@/ui/store', () => ({
  useRabbyDispatch: () => mockDispatch,
  useRabbySelector: (selector: any) => selector(mockState),
}));
jest.mock('@/ui/hooks/usePreference', () => ({
  useThemeMode: () => ({ isDarkTheme: false }),
}));
jest.mock('@/ui/views/Perps/hooks/usePerpsHomePnl', () => ({
  usePerpsHomePnl: () => ({}),
}));
jest.mock('@/ui/views/Perps/hooks/usePerpsDefaultAccount', () => ({
  usePerpsDefaultAccount: jest.fn(),
}));
jest.mock(
  '@/ui/views/Dashboard/components/DashboardPanel/PerpsHomeBalance',
  () => ({ PerpsHomeBalance: () => null })
);
jest.mock('@/ui/component/RateModal/RateModal', () => () => null);
jest.mock('@/ui/views/Dashboard/components/EcologyPopup', () => ({
  EcologyPopup: () => null,
}));
jest.mock('@/ui/views/Dashboard/components/RabbyPointsPopup', () => ({
  RabbyPointsPopup: () => null,
}));
jest.mock('@/ui/views/Dashboard/components/RecentConnections', () => ({
  RecentConnectionsPopup: () => null,
}));
jest.mock('@/ui/views/Dashboard/trackHomeEntryClick', () => ({
  trackHomeEntryClick: jest.fn(),
}));

import { DashboardPanel } from '@/ui/views/Dashboard/components/DashboardPanel';

const APPROVALS_LABEL = 'page.dashboard.home.panel.approvals';

describe('DashboardPanel approval risk badge', () => {
  let root: Root;
  let container: HTMLElement;

  const renderPanel = async (approvalStatus: unknown) => {
    mockApprovalStatus.mockResolvedValue(approvalStatus);
    await act(async () => {
      root.render(React.createElement(DashboardPanel));
    });
  };

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  it('adds up the risky approvals of every chain', async () => {
    await renderPanel([
      {
        chain: 'eth',
        token_approval_danger_cnt: 2,
        nft_approval_danger_cnt: 1,
      },
      {
        chain: 'bsc',
        token_approval_danger_cnt: 4,
        nft_approval_danger_cnt: 0,
      },
    ]);

    expect(container.querySelector('i')?.textContent).toBe('7');
  });

  it.each([
    ['an HTML page', '<html><body>Sign in to the network</body></html>'],
    ['an empty body', ''],
    ['an object', { message: 'blocked' }],
    ['null', null],
  ])('shows the panel without a badge for %s (RABBY-6A8)', async (_, body) => {
    await renderPanel(body);

    expect(mockApprovalStatus).toHaveBeenCalledWith('0xaccount');
    expect(container.textContent).toContain(APPROVALS_LABEL);
    expect(container.querySelector('i')).toBeNull();
  });
});
