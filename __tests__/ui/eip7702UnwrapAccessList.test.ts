import 'reflect-metadata';

jest.mock('@/i18n', () => ({
  __esModule: true,
  default: { t: (key: string) => key },
  t: (key: string) => key,
}));

import { Common, Hardfork } from '@ethereumjs/common';
import { TransactionFactory } from '@ethereumjs/tx';
import {
  EIP1967_BEACON_SLOT,
  EIP1967_IMPLEMENTATION_SLOT,
  isWrapTokenWithdrawCalldata,
  parseAddressFromStorageSlot,
  parseEip7702DelegatedAddress,
  resolveEip7702UnwrapAccessList,
} from '@/utils/eip7702Unwrap';
import {
  buildSignTx,
  convert1559ToLegacy,
  convertLegacyTo1559,
  normalizeTxParams,
} from '@/utils/transaction';

describe('EIP-7702 WrapToken unwrap accessList pre-warming', () => {
  const userAddr = '0x1111111111111111111111111111111111111111';
  const wethAddr = '0x4200000000000000000000000000000000000006';
  const delegateAddr = '0x7702cb554e6bfb442cb743a7df23154544a7176c';
  const implAddr = '0x69007702764179f14f51cdce752f4f775d74e139';
  const withdrawCalldata =
    '0x2e1a7d4d0000000000000000000000000000000000000000000000000de0b6b3a7640000';

  it('detects WETH9 withdraw(uint256) calldata and EIP-7702 delegation bytecode', () => {
    expect(isWrapTokenWithdrawCalldata(withdrawCalldata)).toBe(true);
    expect(isWrapTokenWithdrawCalldata('0xd0e30db0')).toBe(false);
    expect(parseEip7702DelegatedAddress(`0xef0100${delegateAddr.slice(2)}`)).toBe(
      delegateAddr
    );
    expect(parseEip7702DelegatedAddress('0x')).toBeNull();
    expect(
      parseAddressFromStorageSlot(
        `0x000000000000000000000000${implAddr.slice(2)}`
      )
    ).toBe(implAddr);
  });

  it('builds pre-warmed accessList for EIP-7702 delegated EOA unwrapping WETH', async () => {
    const requestETHRpc = jest.fn(
      async (req: { method: string; params: any[] }) => {
        if (req.method === 'eth_getCode') {
          return `0xef0100${delegateAddr.slice(2)}`;
        }
        if (
          req.method === 'eth_getStorageAt' &&
          req.params[1] === EIP1967_IMPLEMENTATION_SLOT
        ) {
          return `0x000000000000000000000000${implAddr.slice(2)}`;
        }
        return '0x0000000000000000000000000000000000000000000000000000000000000000';
      }
    );

    const accessList = await resolveEip7702UnwrapAccessList({
      from: userAddr,
      to: wethAddr,
      data: withdrawCalldata,
      chainServerId: 'base',
      wrapTokenAddress: wethAddr,
      requestETHRpc,
    });

    expect(accessList).toEqual([
      {
        address: userAddr,
        storageKeys: [EIP1967_IMPLEMENTATION_SLOT, EIP1967_BEACON_SLOT],
      },
      {
        address: delegateAddr,
        storageKeys: [],
      },
      {
        address: implAddr,
        storageKeys: [],
      },
    ]);
  });

  it('skips accessList for normal EOA without EIP-7702 delegation', async () => {
    const requestETHRpc = jest.fn(async () => '0x');
    const accessList = await resolveEip7702UnwrapAccessList({
      from: userAddr,
      to: wethAddr,
      data: withdrawCalldata,
      chainServerId: 'base',
      wrapTokenAddress: wethAddr,
      requestETHRpc,
    });
    expect(accessList).toBeUndefined();
    expect(requestETHRpc).toHaveBeenCalledTimes(1);
  });

  it('preserves accessList across normalizeTxParams, buildSignTx, 1559/legacy conversion, and EIP-2930/1559 serialization', () => {
    const rawAccessList = [
      {
        address: userAddr.toUpperCase().replace('0X', '0x'),
        storageKeys: [EIP1967_IMPLEMENTATION_SLOT],
      },
      {
        address: delegateAddr,
        storageKeys: [],
      },
    ];
    const normalized = normalizeTxParams({
      chainId: 56,
      from: userAddr,
      to: wethAddr,
      data: withdrawCalldata,
      value: '0x0',
      gas: '0x15f90',
      gasPrice: '0x3b9aca00',
      nonce: '0x1',
      accessList: rawAccessList,
    } as any);

    const signedCandidate = buildSignTx({
      tx: normalized as any,
      chainId: 56,
    });
    expect((signedCandidate as any).accessList).toHaveLength(2);

    const as1559 = convertLegacyTo1559(signedCandidate);
    expect((as1559 as any).accessList).toHaveLength(2);

    const backToLegacy = convert1559ToLegacy(as1559);
    expect((backToLegacy as any).accessList).toHaveLength(2);

    const common = Common.custom(
      { chainId: 56 },
      { hardfork: Hardfork.Prague, eips: [7702] }
    );
    const eip2930Tx = TransactionFactory.fromTxData(
      {
        ...backToLegacy,
        gasLimit: backToLegacy.gas,
        type: '0x1',
      } as any,
      { common }
    );
    expect(eip2930Tx.type).toBe(1);
    expect((eip2930Tx as any).accessList.length).toBe(2);
  });
});
