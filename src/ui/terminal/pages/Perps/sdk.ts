import { HyperliquidSDK } from '@rabby-wallet/hyperliquid-sdk';
import type { PrepareApproveBuilderFeeResult } from '@rabby-wallet/hyperliquid-sdk';
import { PERPS_AGENT_NAME } from '@/constant/perps';
import type { WalletControllerType } from '@/ui/utils/WalletContext';
import type { Account } from './types';
import { getErrorMessage, isSelfSignAccount } from './utils';

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(getErrorMessage(error));
}

const createSDK = () =>
  new HyperliquidSDK({ isTestnet: false, timeout: 10000 });
let trading: HyperliquidSDK | undefined;
let bbo: HyperliquidSDK | undefined;
export const getTerminalPerpsSDK = () => (trading ??= createSDK());
export const getTerminalBboSDK = () => (bbo ??= createSDK());
export function destroyTerminalBboSDK() {
  bbo?.ws.disconnect();
  bbo = undefined;
}
export function destroyTerminalPerpsSDK() {
  trading?.setExternalSign(undefined);
  trading?.ws.disconnect();
  trading = undefined;
}

export function assertCurrentSDK(sdk: HyperliquidSDK) {
  if (sdk !== trading) throw new Error('Perps session changed');
}

export function applyTerminalPerpsSigner(
  account: Account,
  wallet: WalletControllerType
) {
  const sdk = getTerminalPerpsSDK();
  sdk.setExternalSign(undefined);
  if (!isSelfSignAccount(account.type)) {
    // A vault would give the SDK an independent signing key. V1 permits reads only.
    sdk.initAccount(account.address);
    return false;
  }
  sdk.initAccount(
    account.address,
    undefined,
    account.address,
    PERPS_AGENT_NAME
  );
  sdk.setExternalSign(async (typedData) => {
    assertCurrentSDK(sdk);
    try {
      const signature = await wallet.signPerpsTypedData({
        account,
        typedData,
        useTerminalSigning: true,
      });
      assertCurrentSDK(sdk);
      return signature;
    } catch (error) {
      throw toError(error);
    }
  });
  return true;
}

export async function signPreparedAction(
  wallet: WalletControllerType,
  account: Account,
  sdk: HyperliquidSDK,
  typedData: PrepareApproveBuilderFeeResult
) {
  assertCurrentSDK(sdk);
  if (!isSelfSignAccount(account.type))
    throw new Error('Perps signing unavailable');
  try {
    const signature = await wallet.signPerpsTypedData({
      account,
      typedData,
      useTerminalSigning: true,
    });
    assertCurrentSDK(sdk);
    return { action: typedData.message, nonce: typedData.nonce, signature };
  } catch (error) {
    throw toError(error);
  }
}
