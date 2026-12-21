import { act, createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { BigNumber } from 'bignumber.js';
import { SignMainnetGasSelectorHeader } from '@/ui/views/Approval/components/TxComponents/GasSelector/SignMainnetGasSelectorHeader';
import { SignMainnetCustomGasSheet } from '@/ui/views/Approval/components/TxComponents/GasSelector/SignMainnetCustomGasSheet';
import { SignMainnetShowMoreGasModal } from '@/ui/views/Approval/components/TxComponents/GasSelector/SignMainnetShowMoreGasModal';

jest.mock('@/ui/utils/number', () => ({
  formatGasHeaderUsdValue: String,
  formatTokenAmount: String,
}));
jest.mock('@/ui/utils/trans', () => ({ getGasLevelI18nKey: String }));
jest.mock('ui/assets/sign/tx/gas-blur-cc.svg', () => ({
  ReactComponent: 'svg',
}));
jest.mock('@/ui/assets/arrow-cc.svg', () => ({ ReactComponent: 'svg' }));
jest.mock('@/utils/chain', () => ({ findChain: () => ({}) }));
jest.mock('@/utils/transaction', () => ({ calcMaxPriorityFee: () => 1 }));
jest.mock('antd', () => ({ ...jest.requireActual('antd'), Tooltip: 'span' }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: String }) }));
jest.mock('@/ui/state/securityEngine', () => ({
  useSecurityEngineStore: () => ({ rules: [], processedRules: [] }),
}));
jest.mock('@/ui/views/GasAccount/hooks', () => ({
  useGasAccountSign: () => ({}),
  useGasAccountInfoV2: () => ({}),
}));
jest.mock('@/ui/views/Approval/components/TxComponents/GasMenuButton', () => ({
  MenuButtonStyled: 'button',
}));
jest.mock(
  '@/ui/views/Approval/components/TxComponents/GasSelectorHeader',
  () => ({
    GasMethod: () => null,
  })
);
jest.mock(
  '@/ui/views/Approval/components/SecurityEngine/SecurityLevelTagNoText',
  () => () => null
);
jest.mock(
  '@/ui/views/Approval/components/TxComponents/GasSelector/SignMainnetCustomGasSheet',
  () => ({
    SignMainnetCustomGasSheet: jest.fn(() => null),
  })
);
jest.mock(
  '@/ui/views/Approval/components/TxComponents/GasSelector/SignMainnetShowMoreGasModal',
  () => ({
    SignMainnetShowMoreGasModal: jest.fn(() => null),
  })
);
jest.mock(
  '@/ui/views/Approval/components/TxComponents/GasSelector/SignMainnetSwapGasQuotePopup',
  () => ({
    SignMainnetSwapGasQuotePopup: () => null,
  })
);

const fast = {
  level: 'fast',
  price: 30,
  front_tx_count: 0,
  estimated_seconds: 5,
  priority_price: 1,
  base_fee: 1,
};
const gasList = [fast, { ...fast, level: 'normal', price: 20 }];
const custom = {
  ...fast,
  level: 'custom',
  price: 45,
  maxPriorityFee: 8,
  gasLimit: 21000,
  nonce: 1,
};
const sheet = () =>
  jest.mocked(SignMainnetCustomGasSheet).mock.calls.slice(-1)[0][0];
const menu = () =>
  jest.mocked(SignMainnetShowMoreGasModal).mock.calls.slice(-1)[0][0];

describe('SignTx gas selection after a changed gas estimate', () => {
  let root: Root;
  const previousAct = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  const onChange = jest.fn();
  const changeMethod = jest.fn();
  const render = async (
    insufficient: boolean,
    {
      selected = fast,
      gasAccountCanPay = false,
      disableAutoGasLevelSwitch = false,
    } = {}
  ) => {
    await act(async () => {
      root.render(
        createElement(SignMainnetGasSelectorHeader, {
          onSignTx: true,
          preserveManualGasLevel: true,
          disableAutoGasLevelSwitch,
          tx: {
            chainId: 1,
            from: '0xa',
            to: '0xb',
            value: '0x0',
            data: '0x',
            nonce: '0x1',
          },
          chainId: 1,
          gasLimit: insufficient ? '42000' : '21000',
          nonce: '0x1',
          recommendGasLimit: 21000,
          recommendNonce: '0x1',
          noUpdate: false,
          disableNonce: false,
          is1559: true,
          isHardware: false,
          isSpeedUp: false,
          isCancel: false,
          isReady: true,
          version: 'v2',
          manuallyChangeGasLimit: false,
          errors: [],
          gas: { success: true, gasCostUsd: 1, gasCostAmount: 1 },
          gasPriceMedian: null,
          nativeTokenBalance: '100',
          nativeTokenInsufficient: insufficient,
          gasList,
          selectedGas: selected,
          onChange,
          onAutoChangeGasMethod: changeMethod,
          gasCalcMethod: async () => ({
            gasCostUsd: new BigNumber(1),
            gasCostAmount: new BigNumber(1),
          }),
          checkGasLevelIsNotEnough: async (level, method) => [
            method === 'gasAccount'
              ? !gasAccountCanPay
              : level.level === 'fast',
            1,
            undefined,
          ],
        })
      );
    });
  };

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(document.createElement('div'));
    jest.clearAllMocks();
  });
  afterEach(() => {
    act(() => root.unmount());
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previousAct;
  });

  it('shows an affordable lower price without replacing the default fee or payment method after a refresh', async () => {
    await render(false);
    await render(true, { disableAutoGasLevelSwitch: true });
    expect(menu().levelState).toMatchObject({
      fast: { nativeNotEnough: true, loading: false },
      normal: { nativeNotEnough: false, loading: false },
    });
    expect(menu().selectedGas).toEqual(fast);
    expect(onChange).not.toHaveBeenCalled();
    expect(changeMethod).not.toHaveBeenCalled();
  });

  it('defers auto-downgrading while a draft is open and resumes after cancel', async () => {
    await render(false);
    act(() => menu().onEditCustomGas!());
    await render(true);
    expect(sheet().visible).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => sheet().onClose());
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ level: 'normal', price: 20 })
    );
  });

  it('preserves a confirmed custom fee and priority after a refresh', async () => {
    await render(false);
    act(() => sheet().onChange(custom));
    await render(true, { selected: custom });
    expect(onChange.mock.calls).toEqual([[custom]]);
  });

  it('changes only the payment method when the selected fee is affordable via gas account', async () => {
    await render(false);
    const selected = { ...custom, level: fast.level, price: fast.price };
    act(() => menu().onChange(selected));
    await render(true, { selected, gasAccountCanPay: true });
    expect(changeMethod).toHaveBeenCalledWith('gasAccount');
    expect(onChange.mock.calls).toEqual([[selected]]);
  });
});
