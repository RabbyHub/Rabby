import BigNumber from 'bignumber.js';
import { KEYRING_CLASS, KEYRING_TYPE } from 'consts';
import { getEIP7702MiniGasLimit } from '@/background/utils/7702';
import { intToHex } from '@/ui/utils/number';
import { buildTempoTransaction } from '@/utils/tempo';
import { WaitingSignComponent } from '@/ui/views/Approval/components/map';
import * as approvalGuard from '@/ui/views/Approval/components/SignTx/core/approvalGuard';
import * as gasEdit from '@/ui/views/Approval/components/SignTx/core/gasEdit';
import * as submit from '@/ui/views/Approval/components/SignTx/core/submit';
import { bindCallbacks, SIGN_TX_FILE } from './signTxSource';

jest.mock('@/i18n', () => ({
  __esModule: true,
  default: { t: (key: string) => key },
}));

/**
 * Characterization tests for SignTx's submit and gas-edit handlers. They run
 * the page's real handlers (extracted from the component source) and pin the
 * exact `resolveApproval` payloads, wallet calls and state updates, so moving
 * the logic out of the component cannot change what gets signed.
 */

const HANDLERS = [
  'canSubmitCurrentApproval',
  'handleAllow',
  'handleCoboArugsConfirm',
  'handleGasChange',
  'handleAdvancedSettingsChange',
];

const FROM = '0x1111111111111111111111111111111111111111';
const TO = '0x2222222222222222222222222222222222222222';

const baseTx = () => ({
  chainId: 1,
  from: FROM,
  to: TO,
  data: '0xabcdef',
  value: '0x0',
  nonce: '0x4',
  gas: '0x5208',
  gasPrice: '0x3b9aca00',
  type: undefined as string | undefined,
  // Tempo-only fields that must be stripped from non-Tempo transactions.
  calls: [{ to: TO, data: '0xabcdef', value: '0x0' }],
  feeToken: undefined as string | undefined,
  feePayer: false,
  feePayerSignature: null,
  nonceKey: '0x1',
  keyAuthorization: undefined,
  validBefore: undefined,
  validAfter: undefined,
});

const explainResponse = { trace_id: 'trace-1', pre_exec: { success: true } };

function createScope(overrides: Record<string, any> = {}) {
  const approval = {
    id: 'approval-1',
    signingTxId: 'signing-1',
    data: { approvalComponent: 'SignTx' },
  };
  const scope: Record<string, any> = {
    // helpers and constants the handlers close over
    BigNumber,
    KEYRING_TYPE,
    WaitingSignComponent,
    intToHex,
    ...approvalGuard,
    ...gasEdit,
    ...submit,
    validateGasPriceRange: jest.fn(() => true),
    Modal: { error: jest.fn() },
    Sentry: { captureException: jest.fn() },
    t: (key: string) => `t:${key}`,
    // approval
    approval,
    approvalId: 'approval-1',
    getApproval: jest.fn(async () => scope.approval),
    resolveApproval: jest.fn(),
    isCurrentSecurityEvaluation: jest.fn(() => true),
    activeApprovalPopup: jest.fn(() => false),
    invokeEnterPassphrase: jest.fn(async () => undefined),
    // component state
    params: { $ctx: { ga: { source: 'dapp' } } },
    currentAccount: {
      type: KEYRING_CLASS.PRIVATE_KEY,
      address: FROM,
      brandName: 'PrivateKey',
    },
    chain: { serverId: 'eth', enum: 'ETH' },
    chainId: 1,
    tx: baseTx(),
    realNonce: '0x5',
    gasLimit: '0x7530',
    selectedGas: { level: 'normal', price: 1000000000 },
    gasList: [
      { level: 'normal', price: 1 },
      { level: 'custom', price: 2 },
    ],
    support1559: false,
    maxPriorityFee: 0,
    enable7702: false,
    isSpeedUp: false,
    isCancel: false,
    isSwap: false,
    isSend: true,
    reqId: 'req-1',
    txDetail: explainResponse,
    checkErrors: [],
    actionData: { send: { to: TO } },
    actionRequireData: { protocol: null },
    pushInfo: { type: 'default', lowGasDeadline: 60 },
    effectiveGasMethod: 'native',
    effectiveGasAccountCanPay: false,
    useGasLess: false,
    sig: 'gas-account-sig',
    logId: { current: 'log-1' },
    isGnosisAccount: false,
    isCoboArugsAccount: false,
    safeInfo: null,
    coboArgusInfo: {
      networkId: '1',
      safeModuleAddress: '0x3333333333333333333333333333333333333333',
    },
    txRevisionRef: { current: 0 },
    wallet: {
      updateLastTimeGasSelection: jest.fn(async () => undefined),
      updateSigningTx: jest.fn(async () => undefined),
      coboSafeBuildTransaction: jest.fn(async () => ({
        to: '0x4444444444444444444444444444444444444444',
        data: '0xc0b0',
      })),
      coboSafeResetCurrentAccount: jest.fn(async () => undefined),
      getCurrentAccount: jest.fn(async () => null),
      sendRequest: jest.fn(),
      clearPageStateCache: jest.fn(),
    },
    // setters
    setDrawerVisible: jest.fn(),
    setSelectedGas: jest.fn(),
    setGasList: jest.fn(),
    setTx: jest.fn(),
    setMaxPriorityFee: jest.fn(),
    setGasLimit: jest.fn(),
    setManuallyChangeGasLimit: jest.fn(),
    setRealNonce: jest.fn(),
    setNonceChanged: jest.fn(),
    ...overrides,
  };
  return bindCallbacks(SIGN_TX_FILE, HANDLERS, scope);
}

/** The transaction fields every non-Tempo submit sends, before gas/nonce. */
const legacySubmitTransaction = (tx = baseTx()) => ({
  from: tx.from,
  to: tx.to,
  data: tx.data,
  nonce: tx.nonce,
  value: tx.value,
  chainId: tx.chainId,
  gas: '',
  type: tx.type,
  feeToken: tx.feeToken,
  gasPrice: tx.gasPrice,
});

const signingTxUpdate = (scope: Record<string, any>) => ({
  rawTx: { nonce: scope.realNonce || scope.tx.nonce },
  explain: {
    ...scope.txDetail,
    approvalId: scope.approval.id,
    calcSuccess: !(scope.checkErrors.length > 0),
  },
  action: {
    actionData: scope.actionData,
    requiredData: scope.actionRequireData,
  },
});

describe('canSubmitCurrentApproval', () => {
  test('accepts only the active SignTx approval with a current security evaluation', async () => {
    const scope = createScope();
    expect(await scope.canSubmitCurrentApproval()).toBe(true);
    expect(scope.isCurrentSecurityEvaluation).toHaveBeenCalledTimes(2);
  });

  test('skips the approval lookup when the security evaluation is stale', async () => {
    const scope = createScope();
    scope.isCurrentSecurityEvaluation.mockReturnValue(false);
    expect(await scope.canSubmitCurrentApproval()).toBe(false);
    expect(scope.getApproval).not.toHaveBeenCalled();
  });

  test.each([
    ['missing', null],
    ['another id', { id: 'approval-2', data: { approvalComponent: 'SignTx' } }],
    [
      'another component',
      { id: 'approval-1', data: { approvalComponent: 'SignText' } },
    ],
  ])('rejects %s approval', async (_, approval) => {
    const scope = createScope({ approval });
    expect(await scope.canSubmitCurrentApproval()).toBe(false);
  });

  test('rejects when the evaluation goes stale while the approval loads', async () => {
    const scope = createScope();
    scope.isCurrentSecurityEvaluation
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(false);
    expect(await scope.canSubmitCurrentApproval()).toBe(false);
  });
});

describe('handleAllow', () => {
  test('signs a legacy transaction through the keyring waiting component', async () => {
    const scope = createScope();
    await scope.handleAllow();

    expect(scope.validateGasPriceRange).toHaveBeenCalledWith(scope.tx);
    expect(scope.wallet.updateLastTimeGasSelection).toHaveBeenCalledWith(1, {
      lastTimeSelect: 'gasLevel',
      gasLevel: 'normal',
    });
    expect(scope.wallet.updateSigningTx).toHaveBeenCalledWith(
      'signing-1',
      signingTxUpdate(scope)
    );
    expect(scope.resolveApproval).toHaveBeenCalledTimes(1);
    expect(scope.resolveApproval.mock.calls[0][0]).toStrictEqual({
      ...legacySubmitTransaction(),
      isSend: true,
      nonce: '0x5',
      gas: '0x7530',
      uiRequestComponent: 'PrivatekeyWaiting',
      type: KEYRING_CLASS.PRIVATE_KEY,
      address: FROM,
      traceId: 'trace-1',
      extra: { brandName: 'PrivateKey' },
      $account: scope.currentAccount,
      $ctx: scope.params.$ctx,
      signingTxId: 'signing-1',
      pushType: 'default',
      lowGasDeadline: 60,
      reqId: 'req-1',
      isGasLess: false,
      isGasAccount: false,
      logId: 'log-1',
      sig: 'gas-account-sig',
    });
    expect(scope.invokeEnterPassphrase).not.toHaveBeenCalled();
    expect(scope.setDrawerVisible).not.toHaveBeenCalled();
  });

  test('signs an EIP-1559 custom fee and remembers it as a custom price', async () => {
    const tx = {
      ...baseTx(),
      gasPrice: undefined,
      maxFeePerGas: '0x77359400',
      maxPriorityFeePerGas: '0x1',
    };
    const scope = createScope({
      tx,
      support1559: true,
      maxPriorityFee: 1500000000.4,
      selectedGas: { level: 'custom', price: 2000000000 },
    });
    await scope.handleAllow();

    expect(scope.wallet.updateLastTimeGasSelection).toHaveBeenCalledWith(1, {
      lastTimeSelect: 'gasPrice',
      gasPrice: 2000000000,
      maxPriorityFee: 1500000000,
    });
    const payload = scope.resolveApproval.mock.calls[0][0];
    expect(payload.maxFeePerGas).toBe('0x77359400');
    expect(payload.maxPriorityFeePerGas).toBe(intToHex(1500000000));
    expect('gasPrice' in payload).toBe(false);
  });

  test('remembers a legacy custom price without a priority fee', async () => {
    const scope = createScope({
      selectedGas: { level: 'custom', price: 1000000000 },
      maxPriorityFee: 7,
    });
    await scope.handleAllow();
    expect(scope.wallet.updateLastTimeGasSelection).toHaveBeenCalledWith(1, {
      lastTimeSelect: 'gasPrice',
      gasPrice: 1000000000,
      maxPriorityFee: null,
    });
  });

  test.each(['isSpeedUp', 'isCancel', 'isSwap'])(
    'does not remember the gas choice for %s',
    async (flag) => {
      const scope = createScope({ [flag]: true });
      await scope.handleAllow();
      expect(scope.wallet.updateLastTimeGasSelection).not.toHaveBeenCalled();
      expect(scope.resolveApproval).toHaveBeenCalledTimes(1);
    }
  );

  test('asks a seed-phrase account for its passphrase first', async () => {
    const scope = createScope({
      currentAccount: {
        type: KEYRING_TYPE.HdKeyring,
        address: FROM,
        brandName: 'HD',
      },
    });
    await scope.handleAllow();
    expect(scope.invokeEnterPassphrase).toHaveBeenCalledWith(FROM);
    expect(scope.resolveApproval.mock.calls[0][0].uiRequestComponent).toBe(
      'PrivatekeyWaiting'
    );
  });

  test('sends gasless and gas-account flags by payment method', async () => {
    const native = createScope({ useGasLess: true });
    await native.handleAllow();
    expect(native.resolveApproval.mock.calls[0][0]).toMatchObject({
      isGasLess: true,
      isGasAccount: false,
    });

    const gasAccount = createScope({
      useGasLess: true,
      effectiveGasMethod: 'gasAccount',
      effectiveGasAccountCanPay: true,
    });
    await gasAccount.handleAllow();
    expect(gasAccount.resolveApproval.mock.calls[0][0]).toMatchObject({
      isGasLess: false,
      isGasAccount: true,
    });
  });

  test('builds a Tempo fee-payer transaction for gas-account payment', async () => {
    const tx = {
      ...baseTx(),
      chainId: 4217,
      feeToken: '0x20c0000000000000000000000000000000000001',
    };
    const scope = createScope({
      tx,
      chain: { serverId: 'tempo', enum: 'TEMPO' },
      effectiveGasMethod: 'gasAccount',
      effectiveGasAccountCanPay: true,
    });
    await scope.handleAllow();

    const transaction = {
      from: tx.from,
      to: tx.to,
      data: tx.data,
      nonce: tx.nonce,
      value: tx.value,
      chainId: tx.chainId,
      gas: '',
      type: tx.type,
      calls: tx.calls,
      feeToken: tx.feeToken,
      feePayer: tx.feePayer,
      feePayerSignature: undefined,
      nonceKey: tx.nonceKey,
      keyAuthorization: tx.keyAuthorization,
      validBefore: tx.validBefore,
      validAfter: tx.validAfter,
      gasPrice: tx.gasPrice,
    };
    const expected = buildTempoTransaction(transaction as any, {
      stripTopLevelData: true,
      feePayer: true,
    });
    const payload = scope.resolveApproval.mock.calls[0][0];
    expect(payload).toStrictEqual({
      ...expected,
      isSend: true,
      nonce: '0x5',
      gas: '0x7530',
      uiRequestComponent: 'PrivatekeyWaiting',
      type: KEYRING_CLASS.PRIVATE_KEY,
      address: FROM,
      traceId: 'trace-1',
      extra: { brandName: 'PrivateKey' },
      $account: scope.currentAccount,
      $ctx: scope.params.$ctx,
      signingTxId: 'signing-1',
      pushType: 'default',
      lowGasDeadline: 60,
      reqId: 'req-1',
      isGasLess: false,
      isGasAccount: true,
      logId: 'log-1',
      sig: 'gas-account-sig',
    });
    expect(payload.feePayer).toBe(true);
    expect(payload.data).toBeUndefined();
  });

  test('opens the Safe drawer instead of signing for a Gnosis account', async () => {
    const scope = createScope({
      isGnosisAccount: true,
      currentAccount: { type: KEYRING_TYPE.GnosisKeyring, address: FROM },
    });
    await scope.handleAllow();
    expect(scope.wallet.updateSigningTx).toHaveBeenCalledTimes(1);
    expect(scope.setDrawerVisible).toHaveBeenCalledWith(true);
    expect(scope.resolveApproval).not.toHaveBeenCalled();
  });

  test('resolves directly for an account without a waiting component', async () => {
    const scope = createScope({
      currentAccount: { type: 'CustomKeyring', address: FROM },
    });
    await scope.handleAllow();
    expect(scope.resolveApproval.mock.calls[0][0]).toStrictEqual({
      ...legacySubmitTransaction(),
      nonce: '0x5',
      gas: '0x7530',
      isSend: true,
      traceId: 'trace-1',
      signingTxId: 'signing-1',
      pushType: 'default',
      lowGasDeadline: 60,
      reqId: 'req-1',
      logId: 'log-1',
    });
  });

  test('falls back to the transaction nonce when none was recommended', async () => {
    const scope = createScope({ realNonce: '' });
    await scope.handleAllow();
    expect(scope.resolveApproval.mock.calls[0][0].nonce).toBe('0x4');
    expect(scope.wallet.updateSigningTx.mock.calls[0][1].rawTx).toEqual({
      nonce: '0x4',
    });
  });

  test('skips the signing-tx record without a signing tx id', async () => {
    const scope = createScope();
    scope.approval = { ...scope.approval, signingTxId: undefined };
    await scope.handleAllow();
    expect(scope.wallet.updateSigningTx).not.toHaveBeenCalled();
    expect(scope.resolveApproval.mock.calls[0][0].signingTxId).toBeUndefined();
  });

  test.each([
    ['no gas level is selected', { selectedGas: null }],
    ['another approval is active', { approvalId: 'approval-2' }],
  ])('does nothing when %s', async (_, overrides) => {
    const scope = createScope(overrides);
    await scope.handleAllow();
    expect(scope.wallet.updateLastTimeGasSelection).not.toHaveBeenCalled();
    expect(scope.resolveApproval).not.toHaveBeenCalled();
  });

  test('does nothing while another approval popup is open', async () => {
    const scope = createScope();
    scope.activeApprovalPopup.mockReturnValue(true);
    await scope.handleAllow();
    expect(scope.invokeEnterPassphrase).not.toHaveBeenCalled();
    expect(scope.resolveApproval).not.toHaveBeenCalled();
  });

  test('shows the error and stops on an out-of-range gas price', async () => {
    const scope = createScope();
    const error = new Error('GasPrice too high');
    scope.validateGasPriceRange.mockImplementation(() => {
      throw error;
    });
    await scope.handleAllow();
    expect(scope.Modal.error).toHaveBeenCalledWith({
      title: 'Error',
      content: 'GasPrice too high',
    });
    expect(scope.Sentry.captureException).toHaveBeenCalledWith(error);
    expect(scope.wallet.updateLastTimeGasSelection).not.toHaveBeenCalled();
    expect(scope.resolveApproval).not.toHaveBeenCalled();
  });

  test.each([
    ['approval changes', 'approval'],
    ['security evaluation goes stale', 'security'],
  ])(
    'does not sign when the %s before submitting',
    async (_, change) => {
      const scope = createScope();
      scope.wallet.updateLastTimeGasSelection.mockImplementation(async () => {
        if (change === 'approval') {
          scope.approval = { ...scope.approval, id: 'approval-2' };
        } else {
          scope.isCurrentSecurityEvaluation.mockReturnValue(false);
        }
      });
      await scope.handleAllow();
      expect(scope.wallet.updateSigningTx).not.toHaveBeenCalled();
      expect(scope.resolveApproval).not.toHaveBeenCalled();
    }
  );
});

describe('handleCoboArugsConfirm', () => {
  const delegate = {
    type: KEYRING_CLASS.PRIVATE_KEY,
    address: '0x5555555555555555555555555555555555555555',
  };

  test('sends the delegated transaction and resolves with the original one', async () => {
    const scope = createScope({ isCoboArugsAccount: true });
    await scope.handleCoboArugsConfirm(delegate);

    expect(scope.wallet.coboSafeBuildTransaction).toHaveBeenCalledWith({
      tx: { ...scope.tx },
      chainServerId: '1',
      coboSafeAddress: scope.coboArgusInfo.safeModuleAddress,
      account: delegate,
    });
    expect(scope.wallet.sendRequest).toHaveBeenCalledWith({
      $ctx: scope.params.$ctx,
      method: 'eth_sendTransaction',
      params: [
        {
          gas: scope.tx.gas,
          gasPrice: scope.tx.gasPrice,
          chainId: 1,
          to: '0x4444444444444444444444444444444444444444',
          data: '0xc0b0',
          isCoboSafe: true,
        },
      ],
    });
    expect(scope.resolveApproval.mock.calls[0][0]).toStrictEqual({
      ...scope.tx,
      nonce: '0x5',
      gas: '0x7530',
      isSend: true,
      traceId: 'trace-1',
      signingTxId: 'signing-1',
      pushType: 'default',
      lowGasDeadline: 60,
      reqId: 'req-1',
      logId: 'log-1',
    });
    expect(scope.wallet.clearPageStateCache).toHaveBeenCalledTimes(1);
  });

  test('explains a missing Cobo permission and resets the delegate', async () => {
    const scope = createScope({ isCoboArugsAccount: true });
    const error = new Error('execution reverted: E48');
    scope.wallet.coboSafeBuildTransaction.mockRejectedValue(error);
    await scope.handleCoboArugsConfirm(delegate);
    expect(scope.wallet.coboSafeResetCurrentAccount).toHaveBeenCalledTimes(1);
    expect(scope.Modal.error).toHaveBeenCalledWith({
      title: 'Error',
      content: 't:page.signTx.coboSafeNotPermission',
    });
    expect(scope.Sentry.captureException).toHaveBeenCalledWith(error);
    expect(scope.resolveApproval).not.toHaveBeenCalled();
  });

  test.each([
    ['the approval disappears', null, true],
    [
      'the approval component changes',
      { id: 'approval-1', data: { approvalComponent: 'SignText' } },
      true,
    ],
    [
      'another approval takes over',
      { id: 'approval-2', data: { approvalComponent: 'SignTx' } },
      false,
    ],
  ])(
    'does not send when %s',
    async (_, nextApproval, resetsDelegate) => {
      const scope = createScope({ isCoboArugsAccount: true });
      scope.wallet.getCurrentAccount.mockResolvedValue(delegate);
      scope.wallet.coboSafeBuildTransaction.mockImplementation(async () => {
        scope.approval = nextApproval;
        return { to: TO };
      });
      await scope.handleCoboArugsConfirm(delegate);
      expect(scope.wallet.sendRequest).not.toHaveBeenCalled();
      expect(scope.resolveApproval).not.toHaveBeenCalled();
      expect(scope.wallet.coboSafeResetCurrentAccount).toHaveBeenCalledTimes(
        resetsDelegate ? 1 : 0
      );
    }
  );

  test('keeps an unrelated current account when the security evaluation goes stale', async () => {
    const scope = createScope({ isCoboArugsAccount: true });
    scope.wallet.getCurrentAccount.mockResolvedValue({
      ...delegate,
      address: FROM,
    });
    scope.isCurrentSecurityEvaluation.mockReturnValueOnce(true);
    scope.isCurrentSecurityEvaluation.mockReturnValueOnce(true);
    scope.isCurrentSecurityEvaluation.mockReturnValue(false);
    await scope.handleCoboArugsConfirm(delegate);
    expect(scope.wallet.sendRequest).not.toHaveBeenCalled();
    expect(scope.wallet.coboSafeResetCurrentAccount).not.toHaveBeenCalled();
  });
});

describe('handleGasChange', () => {
  const level = {
    level: 'fast',
    front_tx_count: 0,
    estimated_seconds: 15,
    base_fee: 1,
    price: 27.4,
    priority_price: 2,
    gasLimit: 65000,
    nonce: 7,
    maxPriorityFee: 3,
  };

  test('applies a legacy gas level, limit and nonce', () => {
    const scope = createScope();
    scope.handleGasChange(level);
    expect(scope.txRevisionRef.current).toBe(1);
    expect(scope.setSelectedGas).toHaveBeenCalledWith({
      level: 'fast',
      front_tx_count: 0,
      estimated_seconds: 15,
      base_fee: 1,
      price: 27,
      priority_price: 2,
    });
    expect(scope.setGasList).not.toHaveBeenCalled();
    expect(scope.setTx).toHaveBeenCalledWith({
      ...scope.tx,
      gasPrice: '0x1b',
      gas: '0xfde8',
      nonce: '0x7',
    });
    expect(scope.setMaxPriorityFee).not.toHaveBeenCalled();
    expect(scope.setGasLimit).toHaveBeenCalledWith('0xfde8');
    expect(scope.setManuallyChangeGasLimit).toHaveBeenCalledWith(true);
    expect(scope.setRealNonce).toHaveBeenCalledWith('0x7');
    expect(scope.setNonceChanged).toHaveBeenCalledWith(true);
  });

  test('applies an EIP-1559 level with a capped priority fee', () => {
    const scope = createScope({ support1559: true });
    scope.handleGasChange({ ...level, price: 20, maxPriorityFee: 50 });
    expect(scope.setTx).toHaveBeenCalledWith({
      ...scope.tx,
      maxFeePerGas: '0x14',
      maxPriorityFeePerGas: '0x14',
      gas: '0xfde8',
      nonce: '0x7',
    });
    expect(scope.setMaxPriorityFee).toHaveBeenCalledWith(20);
  });

  test('replaces the custom entry in the gas list', () => {
    const scope = createScope();
    const custom = { ...level, level: 'custom' };
    scope.handleGasChange(custom);
    expect(scope.setGasList).toHaveBeenCalledWith([
      { level: 'normal', price: 1 },
      custom,
    ]);
  });

  test('leaves the limit and nonce flags alone when nothing changed', () => {
    const scope = createScope({ gasLimit: '0xfde8', realNonce: '0x7' });
    scope.handleGasChange(level);
    expect(scope.setManuallyChangeGasLimit).not.toHaveBeenCalled();
    expect(scope.setNonceChanged).not.toHaveBeenCalled();
    expect(scope.setRealNonce).toHaveBeenCalledWith('0x7');
  });

  test('raises an EIP-7702 limit to the revoke minimum', () => {
    const scope = createScope({ enable7702: true });
    scope.handleGasChange({ ...level, gasLimit: 21000 });
    const expected = getEIP7702MiniGasLimit(intToHex(21000));
    expect(scope.setGasLimit).toHaveBeenCalledWith(expected);
    expect(scope.setTx.mock.calls[0][0].gas).toBe(expected);
  });

  test.each([
    ['the Safe nonce', { nonce: 7 }, 7, '0x7'],
    ['a nonce above the Safe nonce', { nonce: 7 }, 9, '0x9'],
    ['a nonce below the Safe nonce', { nonce: 7 }, 5, '0x7'],
  ])('keeps a Gnosis nonce valid for %s', (_, safeInfo, nonce, expected) => {
    const scope = createScope({ isGnosisAccount: true, safeInfo });
    scope.handleGasChange({ ...level, nonce });
    expect(scope.setRealNonce).toHaveBeenCalledWith(expected);
  });

  test('leaves a Gnosis nonce alone before the Safe info loads', () => {
    const scope = createScope({ isGnosisAccount: true, safeInfo: null });
    scope.handleGasChange(level);
    expect(scope.setRealNonce).not.toHaveBeenCalled();
    expect(scope.setNonceChanged).toHaveBeenCalledWith(true);
  });
});

describe('handleAdvancedSettingsChange', () => {
  test('updates the latest transaction with the edited limit and nonce', () => {
    const scope = createScope();
    scope.handleAdvancedSettingsChange({ gasLimit: 65000, nonce: 7 });
    expect(scope.txRevisionRef.current).toBe(1);
    const update = scope.setTx.mock.calls[0][0];
    expect(typeof update).toBe('function');
    expect(update({ ...baseTx(), gasPrice: '0x99' })).toStrictEqual({
      ...baseTx(),
      gasPrice: '0x99',
      gas: '0xfde8',
      nonce: '0x7',
    });
    expect(scope.setGasLimit).toHaveBeenCalledWith('0xfde8');
    expect(scope.setManuallyChangeGasLimit).toHaveBeenCalledWith(true);
    expect(scope.setRealNonce).toHaveBeenCalledWith('0x7');
    expect(scope.setNonceChanged).toHaveBeenCalledWith(true);
  });

  test('marks an explicit limit edit as manual even at the same value', () => {
    const scope = createScope({ gasLimit: '0xfde8', realNonce: '0x7' });
    scope.handleAdvancedSettingsChange({
      gasLimit: 65000,
      nonce: 7,
      gasLimitEdited: true,
    });
    expect(scope.setManuallyChangeGasLimit).toHaveBeenCalledWith(true);
    expect(scope.setNonceChanged).not.toHaveBeenCalled();
  });

  test('leaves the manual flag alone for an unchanged limit', () => {
    const scope = createScope({ gasLimit: '0xfde8' });
    scope.handleAdvancedSettingsChange({ gasLimit: 65000, nonce: 5 });
    expect(scope.setManuallyChangeGasLimit).not.toHaveBeenCalled();
    expect(scope.setNonceChanged).not.toHaveBeenCalled();
  });

  test('uses the Safe nonce when the edit goes below it', () => {
    const scope = createScope({
      isGnosisAccount: true,
      safeInfo: { nonce: 10 },
    });
    scope.handleAdvancedSettingsChange({ gasLimit: 65000, nonce: 7 });
    expect(scope.setRealNonce).toHaveBeenCalledWith('0xa');
  });
});
