import { KEYRING_TYPE } from 'consts';
import { isActiveSignTxApproval } from '@/ui/views/Approval/components/SignTx/core/approvalGuard';
import {
  applyGasLevelToTx,
  resolveEditedRealNonce,
  toEditedGasLimit,
} from '@/ui/views/Approval/components/SignTx/core/gasEdit';
import {
  buildLastTimeGasSelection,
  buildSignTxResolveParams,
  buildSubmitTransaction,
} from '@/ui/views/Approval/components/SignTx/core/submit';

jest.mock('@/i18n', () => ({
  __esModule: true,
  default: { t: (key: string) => key },
}));

const tx = {
  chainId: 1,
  from: '0x1111111111111111111111111111111111111111',
  to: '0x2222222222222222222222222222222222222222',
  data: '0xabcdef',
  value: '0x0',
  nonce: '0x4',
  gas: '0x5208',
  gasPrice: '0x3b9aca00',
};

describe('isActiveSignTxApproval', () => {
  const approval = { id: 'a', data: { approvalComponent: 'SignTx' } };

  test('matches only the same SignTx request', () => {
    expect(isActiveSignTxApproval(approval, 'a')).toBe(true);
    expect(isActiveSignTxApproval(approval, 'b')).toBe(false);
    expect(isActiveSignTxApproval(approval, undefined)).toBe(false);
    expect(
      isActiveSignTxApproval(
        { id: 'a', data: { approvalComponent: 'SignTypedData' } },
        'a'
      )
    ).toBe(false);
    expect(isActiveSignTxApproval(null, 'a')).toBe(false);
    expect(isActiveSignTxApproval(undefined, 'a')).toBe(false);
  });
});

describe('gas edits', () => {
  test('keeps an EIP-7702 limit at or above the revoke minimum', () => {
    expect(toEditedGasLimit(21000, false)).toBe('0x5208');
    const raised = toEditedGasLimit(21000, true);
    expect(Number(raised)).toBeGreaterThan(21000);
    expect(toEditedGasLimit(10_000_000, true)).toBe('0x989680');
  });

  test.each([
    [false, null, 3, '0x3'],
    [true, { nonce: 3 }, 3, '0x3'],
    [true, { nonce: 3 }, 2, '0x3'],
    [true, null, 2, undefined],
  ])(
    'resolves the signed nonce (gnosis=%p, safe=%p, picked=%p)',
    (isGnosisAccount, safeInfo, nonce, expected) => {
      expect(resolveEditedRealNonce({ nonce, isGnosisAccount, safeInfo })).toBe(
        expected
      );
    }
  );

  test('applies legacy and EIP-1559 fee levels', () => {
    expect(
      applyGasLevelToTx({
        tx,
        price: 9.6,
        maxPriorityFee: 1,
        gasLimit: '0x1',
        nonce: '0x2',
        support1559: false,
      })
    ).toStrictEqual({
      tx: { ...tx, gasPrice: '0xa', gas: '0x1', nonce: '0x2' },
    });
    expect(
      applyGasLevelToTx({
        tx,
        price: 10,
        maxPriorityFee: 3.4,
        gasLimit: '0x1',
        nonce: '0x2',
        support1559: true,
      })
    ).toStrictEqual({
      tx: {
        ...tx,
        maxFeePerGas: '0xa',
        maxPriorityFeePerGas: '0x3',
        gas: '0x1',
        nonce: '0x2',
      },
      maxPriorityFee: 3,
    });
  });
});

describe('submit', () => {
  test('remembers a preset gas level by name', () => {
    expect(
      buildLastTimeGasSelection({
        selectedGas: { level: 'fast' },
        tx,
        support1559: false,
        maxPriorityFee: 0,
      })
    ).toStrictEqual({ lastTimeSelect: 'gasLevel', gasLevel: 'fast' });
  });

  test('keeps only signed fields and drops Tempo fields off Tempo', () => {
    const submitted = buildSubmitTransaction({
      tx: {
        ...tx,
        calls: [{ to: tx.to, data: '0x' }],
        feePayer: true,
        nonceKey: '0x1',
        // Not a signed field.
        isSend: true,
      } as any,
      chainServerId: 'eth',
      support1559: false,
      maxPriorityFee: 0,
      gasMethod: 'gasAccount',
      accountType: KEYRING_TYPE.SimpleKeyring,
    });
    expect(submitted).toStrictEqual({
      from: tx.from,
      to: tx.to,
      data: tx.data,
      nonce: tx.nonce,
      value: tx.value,
      chainId: tx.chainId,
      gas: '',
      type: undefined,
      feeToken: undefined,
      gasPrice: tx.gasPrice,
    });
  });

  test('does not pay Tempo gas from the gas account for a WalletConnect account', () => {
    const submitted = buildSubmitTransaction({
      tx: tx as any,
      chainServerId: 'tempo',
      support1559: false,
      maxPriorityFee: 0,
      gasMethod: 'gasAccount',
      accountType: KEYRING_TYPE.WalletConnectKeyring,
    });
    expect(submitted.feePayer).toBeUndefined();
    expect(submitted.calls).toBeUndefined();
    expect(submitted.data).toBe(tx.data);
  });

  test('lets the confirmed nonce and gas limit override the transaction', () => {
    const params = buildSignTxResolveParams(
      { ...tx, gas: '' },
      {
        nonce: '0x9',
        gas: '0x7530',
        isSend: false,
        traceId: undefined,
        signingTxId: undefined,
        pushType: 'default',
        lowGasDeadline: undefined,
        reqId: undefined,
        logId: 'log',
      }
    );
    expect(params.nonce).toBe('0x9');
    expect(params.gas).toBe('0x7530');
    expect(params.logId).toBe('log');
  });
});
