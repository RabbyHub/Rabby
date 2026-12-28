import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import eventBus from '@/eventBus';
import { EVENTS } from '@/constant';

const mockWallet = { getSigningTx: jest.fn() };
const mockGetApproval = jest.fn();
const mockPopupView = {
  setTitle: jest.fn(),
  setVisible: jest.fn(),
  setHeight: jest.fn(),
  closePopup: jest.fn(),
  setPopupProps: jest.fn(),
};
let mockContainerProps: any;

jest.mock('react-i18next', () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});
jest.mock('antd', () => ({ message: { success: jest.fn() } }));
jest.mock('ui/assets/walletlogo/ledger.svg', () => 'ledger.svg', {
  virtual: true,
});
jest.mock('ui/utils', () => ({
  bindApproval: jest.fn(),
  hasConnectedLedgerDevice: jest.fn(),
  openInternalPageInTab: jest.fn(),
  useApproval: () => [mockGetApproval, jest.fn(), jest.fn()],
  useCommonPopupView: () => mockPopupView,
  useWallet: () => mockWallet,
}));
jest.mock('ui/utils/gnosis', () => ({ adjustV: jest.fn() }));
jest.mock('@/ui/component/ConnectStatus/useLedgerStatus', () => ({
  useLedgerStatus: () => ({ status: 'CONNECTED' }),
}));
jest.mock('@/ui/hooks/useMiniApprovalDirectSign', () => ({
  useGetTxFailedResultInWaiting: () => ({ value: undefined }),
}));
jest.mock(
  '@/ui/views/Approval/components/Popup/ApprovalPopupContainer',
  () => ({
    ApprovalPopupContainer: (props: any) => {
      mockContainerProps = props;
      return null;
    },
  })
);

import LedgerHardwareWaiting from '@/ui/views/Approval/components/LedgerHardwareWaiting';

const signingOperation = {
  id: 'signing-1',
  origin: 'https://example.com',
  accountAddress: '0x0000000000000000000000000000000000000001',
  accountType: 'Ledger Hardware',
  payloadHash: '0xhash',
};

describe('LedgerHardwareWaiting', () => {
  let root: Root;

  beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    mockContainerProps = undefined;
    mockGetApproval.mockResolvedValue({
      id: 'approval-1',
      data: { approvalType: 'SignText', params: {} },
    });
    root = createRoot(document.createElement('div'));
    await act(async () => {
      root.render(
        React.createElement(LedgerHardwareWaiting as any, {
          params: { signingOperation },
          account: { address: signingOperation.accountAddress },
          approvalId: 'approval-1',
        })
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  it('keeps the retry view when the device error has no message (RABBY-6A2)', async () => {
    await act(async () => {
      eventBus.emit(EVENTS.COMMON_HARDWARE.REJECTED, undefined);
    });

    expect(mockContainerProps).toMatchObject({
      status: 'REJECTED',
      description: '',
    });
  });

  it('keeps the retry view when a failed signature reports no message', async () => {
    await act(async () => {
      eventBus.emit(EVENTS.SIGN_FINISHED, { success: false, signingOperation });
    });

    expect(mockContainerProps).toMatchObject({
      status: 'FAILED',
      description: '',
    });
  });

  it('shows the message of a failed connection', async () => {
    const message = 'ConnectionOpeningError Failed to open the device.';
    await act(async () => {
      eventBus.emit(EVENTS.COMMON_HARDWARE.REJECTED, message);
    });

    expect(mockContainerProps).toMatchObject({
      status: 'REJECTED',
      description: message,
    });
  });
});
