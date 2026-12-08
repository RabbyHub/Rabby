import { createInstance } from 'i18next';
import React, { createElement } from 'react';
import { cleanup, render } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import en from '../../_raw/locales/en/messages.json';
import Actions from '@/ui/views/Approval/components/Actions';
import DeployContract from '@/ui/views/Approval/components/Actions/DeployContract';
import {
  isNativeValueUnexpectedAction,
  NATIVE_VALUE_UNEXPECTED_ACTIONS,
  parseNativeTokenAmount,
  PayNativeTokenNotice,
} from '@/ui/views/Approval/components/Actions/components/PayNativeTokenNotice';

jest.mock('@/ui/views/Approval/components/OriginInfo', () => ({
  OriginInfo: () => null,
}));
jest.mock('@/ui/views/Approval/components/NoActionAlert/NoActionAlert', () => ({
  NoActionAlert: () => null,
}));
jest.mock('@/ui/views/Approval/components/TxComponents/ViewRawModal', () => ({
  __esModule: true,
  default: { open: jest.fn() },
}));
jest.mock(
  '@/ui/views/Approval/components/TxComponents/BalanceChangeWrapper',
  () => ({
    BalanceChangeWrapper: () => null,
  })
);
jest.mock(
  '@/ui/views/Approval/components/Actions/components/TransactionActionList',
  () => ({ TransactionActionList: () => null })
);
jest.mock('@/ui/views/Approval/components/ActionWrapper', () => ({
  ActionWrapper: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/ui/state/securityEngine', () => ({
  SecurityEngineScopeProvider: ({ children }: { children: React.ReactNode }) =>
    children,
}));
jest.mock('@/ui/views/Approval/components/Actions/utils', () => ({
  getActionTypeText: () => 'Action',
}));
jest.mock('@/ui/utils', () => ({
  useWallet: () => ({
    getCustomRpcByChain: jest.fn().mockResolvedValue(null),
  }),
}));

const i18n = createInstance();

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    resources: { en: { translation: en } },
    react: { useSuspense: false },
  });
});

afterEach(cleanup);

const withI18n = (element: React.ReactElement) =>
  createElement(I18nextProvider, { i18n }, element);

const renderNotice = (
  payNativeTokenAmount: string | number,
  nativeTokenSymbol = 'ETH',
  nativeTokenDecimals = 18
) =>
  render(
    withI18n(
      createElement(PayNativeTokenNotice, {
        payNativeTokenAmount,
        nativeTokenSymbol,
        nativeTokenDecimals,
      })
    )
  );

describe('PayNativeTokenNotice', () => {
  test('renders the chain native symbol and handles mixed-case hex', () => {
    const { getByText } = renderNotice('0xDe0b6b3a7640000', 'BNB');
    expect(getByText('Pay BNB')).toBeTruthy();
    expect(getByText('1 BNB')).toBeTruthy();
  });

  test('uses the chain native decimals', () => {
    const { getByText } = renderNotice('100000', 'USDC', 6);
    expect(getByText('0.1 USDC')).toBeTruthy();
  });

  test.each(['0x0', 0, 'not-a-value', '0x'])(
    'renders nothing for %j',
    (value) => {
      const { container } = renderNotice(value);
      expect(container.innerHTML).toBe('');
    }
  );

  test('preserves one wei at full precision', () => {
    expect(parseNativeTokenAmount('0x1', 18)?.toFixed()).toBe(
      '0.000000000000000001'
    );
  });

  test('covers only the requested action fields', () => {
    for (const key of NATIVE_VALUE_UNEXPECTED_ACTIONS) {
      expect(isNativeValueUnexpectedAction({ [key]: {} } as any)).toBe(true);
    }
    for (const key of ['wrapToken', 'deployContract', 'swap', 'contractCall']) {
      expect(isNativeValueUnexpectedAction({ [key]: {} } as any)).toBe(false);
    }
  });
});

describe('DeployContract native payment', () => {
  test('keeps the existing description and native payment row', () => {
    const { getByText } = render(
      withI18n(
        createElement(DeployContract, {
          payNativeTokenAmount: '0xDe0b6b3a7640000',
          nativeTokenSymbol: 'BNB',
          nativeTokenDecimals: 18,
        })
      )
    );
    expect(
      getByText(en.page.signTx.deployContract.description as string)
    ).toBeTruthy();
    expect(getByText('Pay BNB')).toBeTruthy();
    expect(getByText('1 BNB')).toBeTruthy();
  });
});

describe('Actions native payment integration', () => {
  const chain = {
    enum: 'BSC',
    nativeTokenSymbol: 'BNB',
    nativeTokenDecimals: 18,
  } as any;
  const baseProps = {
    chain,
    requireData: null,
    engineResults: [],
    txDetail: {
      balance_change: {},
      pre_exec: { success: true },
      pre_exec_version: 'v2',
    },
    onChange: jest.fn(),
    isSpeedUp: false,
    account: {},
  } as any;

  const renderActions = (
    data: Record<string, any>,
    value = '0xDe0b6b3a7640000',
    multiAction?: Record<string, any>
  ) =>
    render(
      withI18n(
        createElement(Actions, {
          ...baseProps,
          data,
          raw: { value },
          multiAction,
        } as any)
      )
    );

  test('shows the native payment inside the single action container', () => {
    const { getByText } = renderActions({ revokeToken: {} });
    expect(getByText('Pay BNB').closest('.container')).not.toBeNull();
    expect(getByText('1 BNB')).toBeTruthy();
  });

  test('does not show the payment for zero value or an action outside the scope', () => {
    const zero = renderActions({ revokeToken: {} }, '0x0');
    expect(zero.queryByText('Pay BNB')).toBeNull();
    cleanup();

    const swap = renderActions({ swap: {} });
    expect(swap.queryByText('Pay BNB')).toBeNull();
  });

  test('does not show the payment for multi-actions', () => {
    const { queryByText } = renderActions(
      { revokeToken: {} },
      '0xDe0b6b3a7640000',
      {
        actionList: [{ revokeToken: {} }, { approveToken: {} }],
        requireDataList: [null, null],
        engineResultList: [[], []],
        securityScopes: [],
      }
    );
    expect(queryByText('Pay BNB')).toBeNull();
  });
});
