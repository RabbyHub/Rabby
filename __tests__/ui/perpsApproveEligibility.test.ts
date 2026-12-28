const mockGetClearingHouseState = jest.fn();
const mockGetUserRole = jest.fn();

jest.mock('@/ui/state/perps', () => ({
  perpsActions: {
    setAccountNeedApproveAgent: jest.fn(),
    setAccountNeedApproveBuilderFee: jest.fn(),
  },
  usePerpsStore: {
    getState: jest.fn(),
    subscribe: jest.fn(),
  },
}));

jest.mock('@/ui/views/Perps/sdkManager', () => ({
  getPerpsSDK: () => ({
    info: {
      getClearingHouseState: mockGetClearingHouseState,
      getUserRole: mockGetUserRole,
    },
  }),
}));

import { checkNeedDepositBeforeApprove } from '@/ui/views/Perps/utils';

describe('checkNeedDepositBeforeApprove', () => {
  const addr = '0x1111111111111111111111111111111111111111';

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('skips RPCs when cached accountValue is positive', async () => {
    await expect(checkNeedDepositBeforeApprove(addr, '12.5')).resolves.toBe(
      false
    );
    expect(mockGetClearingHouseState).not.toHaveBeenCalled();
    expect(mockGetUserRole).not.toHaveBeenCalled();
  });

  it('skips RPCs when cached spotAccountValue is positive', async () => {
    await expect(
      checkNeedDepositBeforeApprove(addr, '0', '25.0')
    ).resolves.toBe(false);
    expect(mockGetClearingHouseState).not.toHaveBeenCalled();
    expect(mockGetUserRole).not.toHaveBeenCalled();
  });

  it('returns false without checking role when clearinghouse accountValue is positive', async () => {
    mockGetClearingHouseState.mockResolvedValueOnce({
      marginSummary: { accountValue: '5.0' },
    });

    await expect(checkNeedDepositBeforeApprove(addr, '0')).resolves.toBe(false);
    expect(mockGetClearingHouseState).toHaveBeenCalledWith(addr);
    expect(mockGetUserRole).not.toHaveBeenCalled();
  });

  it('returns true when balance is zero and userRole is missing', async () => {
    mockGetClearingHouseState.mockResolvedValueOnce({
      marginSummary: { accountValue: '0' },
    });
    mockGetUserRole.mockResolvedValueOnce({ role: 'missing' });

    await expect(checkNeedDepositBeforeApprove(addr)).resolves.toBe(true);
    expect(mockGetClearingHouseState).toHaveBeenCalledWith(addr);
    expect(mockGetUserRole).toHaveBeenCalledWith(addr);
  });

  it('returns false when balance is zero but userRole is user (previously funded or spot-only unified)', async () => {
    mockGetClearingHouseState.mockResolvedValueOnce({
      marginSummary: { accountValue: '0' },
    });
    mockGetUserRole.mockResolvedValueOnce({ role: 'user' });

    await expect(checkNeedDepositBeforeApprove(addr, 0)).resolves.toBe(false);
    expect(mockGetUserRole).toHaveBeenCalledWith(addr);
  });
});
