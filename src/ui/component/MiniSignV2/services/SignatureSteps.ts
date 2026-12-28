import {
  canKeepGasLimit,
  isEthTransfer,
  prepareTransferGas,
} from '@/utils/transferGas';
import { isOneKeyDisconnectError } from '@/ui/utils/onekey';
import BigNumber from 'bignumber.js';
import { intToHex } from '@/ui/utils/number';
import { findChain, isTestnet } from '@/utils/chain';
import { isHyperEvmChain } from '@/utils/hyperEvm';
import {
  BlockInfo,
  calcGasLimit,
  calcMaxPriorityFee,
  checkGasAndNonce,
  convertLegacyTo1559,
  explainGas,
  getGasTokenBalance,
  getPendingTxs,
  resolveTempoProtocolFallbackGasToken,
} from '@/utils/transaction';

import {
  computeCustomGasPrice,
  selectInitialGas,
} from '@/ui/component/MiniSignV2/domain/gasSelection';
import { sendTransactionByMiniSignV2 as sendTransaction } from '@/ui/utils/sendTransaction';
import {
  parseAction,
  fetchActionRequiredData,
  formatSecurityEngineContext,
  ParsedTransactionActionData,
  ActionRequireData,
} from '@rabby-wallet/rabby-action';
import type { Result } from '@rabby-wallet/rabby-security-engine';
import { getTimeSpan } from '@/ui/utils/time';
import {
  ALIAS_ADDRESS,
  CAN_ESTIMATE_L1_FEE_CHAINS,
  INTERNAL_REQUEST_ORIGIN,
  SUPPORT_1559_KEYRING_TYPE,
} from 'consts';
import { normalizeTxParams } from '@/ui/views/Approval/components/SignTx';
import { getCexInfo } from '@/ui/state/exchange';

import type { OpenApiService } from '@rabby-wallet/rabby-api';
import { buildFingerprint } from '@/ui/component/MiniSignV2/domain/ctx';
import type { SignerCtx } from '@/ui/component/MiniSignV2/domain/ctx';
import type { Account } from '@/background/service/preference';
import type {
  GasLevel,
  MultiAction,
  Tx,
} from '@rabby-wallet/rabby-api/dist/types';
import type { WalletControllerType } from '@/ui/utils';
import type {
  PreparedContext,
  CalcItem,
  SendOptions,
  GasSelectionOptions,
  SecurityResult,
  SignerConfig,
} from '@/ui/component/MiniSignV2/domain/types';
import {
  isLedgerConnectionRecoverableError,
  isLedgerLockError,
} from '@/ui/utils/ledger';
import { t } from 'i18next';
import AuthenticationModalPromise from '../../AuthenticationModal';
import { DrawerProps, ModalProps } from 'antd';
import {
  buildTempoTransaction,
  isTempoChain,
  shouldUseTempoTransaction,
  toTempoCallsTx,
  TxWithTempoExtras,
} from '@/utils/tempo';
import { resolveInternalPendingScope } from '@/utils/preExecScope';

const pickTempoTxFields = (tx: TxWithTempoExtras<Tx>) => ({
  type: tx.type,
  calls: tx.calls,
  feeToken: tx.feeToken,
  feePayer: tx.feePayer,
  feePayerSignature: tx.feePayerSignature,
  nonceKey: tx.nonceKey,
  keyAuthorization: tx.keyAuthorization,
  validBefore: tx.validBefore,
  validAfter: tx.validAfter,
});

const buildMiniSignPreExecTx = (params: {
  tx: TxWithTempoExtras<Tx>;
  chainId: number;
  chainServerId: string;
  gas: string;
  nonce: string;
  gasPrice: string;
  is1559Capable: boolean;
  maxPriorityFee: number;
}) => {
  const {
    tx,
    chainId,
    chainServerId,
    gas,
    nonce,
    gasPrice,
    is1559Capable,
    maxPriorityFee,
  } = params;
  const shouldUseTempoTx = shouldUseTempoTransaction({
    tx: (tx as unknown) as Record<string, unknown>,
    chainServerId,
  });
  const buildTxBase: TxWithTempoExtras<Tx> = {
    chainId,
    data: tx.data || '0x',
    from: tx.from,
    gas,
    nonce,
    to: tx.to,
    value: tx.value,
    gasPrice,
    ...(shouldUseTempoTx ? pickTempoTxFields(tx) : {}),
  };

  let buildTx = buildTxBase;
  if (is1559Capable) {
    buildTx = {
      ...(convertLegacyTo1559(buildTxBase) as TxWithTempoExtras<Tx>),
      ...(shouldUseTempoTx ? pickTempoTxFields(tx) : {}),
    };
    buildTx.maxPriorityFeePerGas =
      maxPriorityFee < 0
        ? buildTx.maxFeePerGas
        : intToHex(Math.round(maxPriorityFee));
  }

  return shouldUseTempoTx
    ? ((buildTempoTransaction(buildTx as any, {
        stripTopLevelData: true,
      }) as unknown) as TxWithTempoExtras<Tx>)
    : buildTx;
};

const buildHistoryGasUsedTx = (tx: TxWithTempoExtras<Tx>) => {
  const shouldUseTempoTx = shouldUseTempoTransaction({
    tx: (tx as unknown) as Record<string, unknown>,
    chainServerId: findChain({ id: tx.chainId })?.serverId,
  });

  if (shouldUseTempoTx) {
    return {
      ...tx,
      nonce: tx.nonce || '0x1',
      gas: tx.gas || '',
    };
  }

  return {
    ...tx,
    nonce: tx.nonce || '0x1',
    data: tx.data,
    value: tx.value || '0x0',
    gas: tx.gas || '',
  };
};

async function recomputeExplainForCalcItems(params: {
  wallet: WalletControllerType;
  chainId: number;
  is1559Capable: boolean;
  gasList: GasLevel[];
  txsCalc: CalcItem[];
  newGas: GasLevel;
  account: Account;
  gasTokenDecimals?: number;
}): Promise<CalcItem[]> {
  const {
    wallet,
    chainId,
    is1559Capable,
    gasList,
    txsCalc,
    newGas,
    account,
    gasTokenDecimals = 18,
  } = params;
  const chain = findChain({ id: chainId })!;
  const maxPriorityFee = calcMaxPriorityFee(
    gasList as any,
    newGas as any,
    chain.id,
    true
  );
  const nextCalc: CalcItem[] = await Promise.all(
    txsCalc.map(async (item) => {
      const newTx = { ...item.tx } as any;
      if (is1559Capable) {
        newTx.maxFeePerGas = intToHex(Math.round(newGas.price));
        newTx.maxPriorityFeePerGas =
          maxPriorityFee < 0
            ? newTx.maxFeePerGas
            : intToHex(Math.round(maxPriorityFee));
        delete newTx.gasPrice;
      } else {
        newTx.gasPrice = intToHex(Math.round(newGas.price));
        delete newTx.maxFeePerGas;
        delete newTx.maxPriorityFeePerGas;
      }
      const gasCost = await explainGas({
        gasUsed: item.gasUsed || 0,
        gasPrice: newGas.price,
        chainId: chain.id,
        nativeTokenPrice: item.preExecResult?.native_token?.price || 0,
        wallet,
        tx: newTx,
        gasLimit: item.gasLimit,
        account,
        gasTokenDecimals,
      });
      return { ...item, tx: newTx, gasCost } as CalcItem;
    })
  );
  return nextCalc;
}

async function computeGasless(params: {
  wallet: WalletControllerType;
  txsCalc: CalcItem[];
  gasPriceWei: number;
}): Promise<ReturnType<OpenApiService['gasLessTxsCheck']>> {
  const { wallet, txsCalc, gasPriceWei } = params;
  try {
    const res = await wallet.openapi.gasLessTxsCheck({
      tx_list: txsCalc.map((i) => ({
        ...i.tx,
        gas: i.gasLimit,
        gasPrice: intToHex(Math.round(gasPriceWei)),
      })),
    });
    return res;
  } catch {
    return { is_gasless: false };
  }
}

async function computeGasAccount(params: {
  wallet: WalletControllerType;
  txsCalc: CalcItem[];
}): Promise<PreparedContext['gasAccount'] | undefined> {
  const { wallet, txsCalc } = params;
  try {
    if (!txsCalc.length) return undefined;
    const sig = await wallet.getGasAccountSig();
    const chain = findChain({ id: txsCalc[0]?.tx.chainId })!;
    const res = await wallet.openapi.checkGasAccountTxs({
      sig: sig.sig || '',
      account_id: sig.accountId || txsCalc[0].tx.from,
      tx_list: txsCalc.map((i) =>
        isTempoChain(chain.serverId)
          ? (toTempoCallsTx(i.tx as any, { stripTopLevelData: true }) as any)
          : i.tx
      ),
    });
    return res as any;
  } catch (e) {
    return undefined;
  }
}

function aggregateCheckErrors(params: {
  txsCalc: CalcItem[];
  nativeTokenBalance?: string;
  gasTokenDecimals?: number;
  gasTokenId?: string;
  tempoPreferredFeeTokenId?: string;
  checkTxValueInBalance?: boolean;
}): PreparedContext['checkErrors'] {
  const {
    txsCalc,
    nativeTokenBalance,
    gasTokenDecimals = 18,
    gasTokenId,
    tempoPreferredFeeTokenId,
    checkTxValueInBalance = true,
  } = params;
  let checkErrors: PreparedContext['checkErrors'] = [];
  if (!txsCalc.length) return checkErrors;
  let balanceLeft = nativeTokenBalance || '0';
  for (const item of txsCalc) {
    const errs = checkGasAndNonce({
      recommendGasLimitRatio: item.recommendGasLimitRatio,
      recommendGasLimit: item.recommendGasLimit ?? item.gasLimit,
      recommendNonce: item.tx.nonce!,
      tx: item.tx,
      gasLimit: item.gasLimit,
      nonce: item.tx.nonce!,
      isCancel: false,
      gasExplainResponse: item.gasCost,
      isSpeedUp: false,
      isGnosisAccount: false,
      nativeTokenBalance: balanceLeft,
      gasTokenDecimals,
      gasTokenId,
      tempoPreferredFeeTokenId,
      checkTxValueInBalance,
    });
    checkErrors = [...checkErrors, ...errs];
    const txValueRaw = checkTxValueInBalance
      ? new BigNumber(item.tx.value || 0)
      : new BigNumber(0);
    balanceLeft = new BigNumber(balanceLeft)
      .minus(txValueRaw)
      .minus(new BigNumber(item.gasCost.maxGasCostRawAmount || 0))
      .toFixed();
  }
  return checkErrors;
}

let retryTxs = [] as Tx[];

export class SignatureSteps {
  static async invokeEnterPassphraseModal(params: {
    wallet: WalletControllerType;
    value?: string;
    getContainer?: ModalProps['getContainer'] | DrawerProps['getContainer'];
  }) {
    const { wallet, value, getContainer } = params;
    const type = 'address';
    let passphrase = '';

    if (!value) {
      return '';
    }

    const [needPassphrase, existingPassphrase] = await Promise.all([
      wallet.getMnemonicKeyringIfNeedPassphrase(type, value),
      wallet.getMnemonicKeyringPassphrase(type, value),
    ]);
    passphrase = existingPassphrase;

    if (!needPassphrase || passphrase) {
      return passphrase;
    }

    await AuthenticationModalPromise({
      confirmText: t('global.confirm'),
      cancelText: t('global.Cancel'),
      placeholder: t('page.manageAddress.enterThePassphrase'),
      title: t('page.manageAddress.enterPassphraseTitle'),
      getContainer: getContainer || undefined,
      forceRender: true,
      async validationHandler(input) {
        passphrase = input;

        if (
          !(await wallet.checkPassphraseBelongToMnemonic(
            type,
            value,
            passphrase
          ))
        ) {
          throw new Error(t('page.manageAddress.passphraseError'));
        }
        return;
      },
    });

    return passphrase;
  }

  static async getSecurityEngineResults(params: {
    wallet: WalletControllerType;
    account: Account;
    chainId: number;
    last: CalcItem;
  }): Promise<SecurityResult | undefined> {
    const { wallet, account, chainId, last } = params;
    const chain = findChain({ id: chainId })!;
    try {
      const actionResp = await wallet.openapi.parseTx({
        chainId: chain.serverId,
        tx: {
          ...last.tx,
          gas: '0x0',
          nonce: last.tx.nonce || '0x1',
          value: last.tx.value || '0x0',
        } as any,
        origin: INTERNAL_REQUEST_ORIGIN,
        addr: account.address,
      });

      let parsedTransactionActionData: ParsedTransactionActionData;
      let actionRequireData: ActionRequireData;
      let parsedTransactionActionDataList:
        | ParsedTransactionActionData[]
        | undefined = undefined;
      let actionRequireDataList: ActionRequireData[] | undefined = undefined;
      let engineResultList: Result[][] | undefined = undefined;
      let engineResult: Result[] = [];

      if (actionResp.action.type === 'multi_actions') {
        const actions = actionResp.action.data as MultiAction;
        const tx = last.tx;
        const res = last.preExecResult;
        parsedTransactionActionDataList = actions.map((action) =>
          parseAction({
            type: 'transaction',
            data: action,
            balanceChange: res.balance_change,
            tx: {
              ...tx,
              gas: '0x0',
              nonce: tx.nonce || '0x1',
              value: tx.value || '0x0',
            },
            preExecVersion: res.pre_exec_version,
            gasUsed: res.gas.gas_used,
            sender: tx.from,
          })
        );
        actionRequireDataList = await Promise.all(
          parsedTransactionActionDataList.map(async (item) => {
            const cexInfo = await getCexInfo(item.send?.to || '', wallet);
            return fetchActionRequiredData({
              type: 'transaction',
              actionData: item,
              contractCall: actionResp.contract_call,
              chainId: chain.serverId,
              sender: account.address,
              walletProvider: {
                ethRpc: wallet.requestETHRpc,
                findChain,
                ALIAS_ADDRESS,
                hasPrivateKeyInWallet: wallet.hasPrivateKeyInWallet,
                hasAddress: wallet.hasAddress,
                getWhitelist: wallet.getWhitelist,
                isWhitelistEnabled: wallet.isWhitelistEnabled,
                getPendingTxsByNonce: wallet.getPendingTxsByNonce,
              },
              cex: cexInfo,
              tx: {
                ...tx,
                gas: '0x0',
                nonce: tx.nonce || '0x1',
                value: tx.value || '0x0',
              },
              apiProvider: isTestnet(chain.serverId)
                ? ((wallet.fakeTestnetOpenapi as unknown) as any)
                : wallet.openapi,
            });
          })
        );
        const ctxList = await Promise.all(
          actionRequireDataList.map((requireData, index) => {
            return formatSecurityEngineContext({
              type: 'transaction',
              actionData: parsedTransactionActionDataList![index],
              requireData,
              chainId: chain.serverId,
              isTestnet: isTestnet(chain.serverId),
              provider: {
                getTimeSpan,
                hasAddress: wallet.hasAddress,
              },
            });
          })
        );
        engineResultList = await Promise.all(
          ctxList.map((ctx) => wallet.executeSecurityEngine(ctx))
        );
        parsedTransactionActionData = parsedTransactionActionDataList[0];
        actionRequireData = actionRequireDataList[0];
      } else {
        parsedTransactionActionData = parseAction({
          type: 'transaction',
          data: actionResp.action,
          balanceChange: last.preExecResult.balance_change,
          tx: { ...last.tx, gas: '0x0' },
          preExecVersion: last.preExecResult.pre_exec_version,
          gasUsed: last.preExecResult.gas.gas_used,
          sender: last.tx.from,
        });
        actionRequireData = await fetchActionRequiredData({
          type: 'transaction',
          actionData: parsedTransactionActionData,
          contractCall: actionResp.contract_call,
          chainId: chain.serverId,
          sender: account.address,
          walletProvider: {
            ethRpc: wallet.requestETHRpc,
            hasPrivateKeyInWallet: wallet.hasPrivateKeyInWallet,
            hasAddress: wallet.hasAddress,
            getWhitelist: wallet.getWhitelist,
            isWhitelistEnabled: wallet.isWhitelistEnabled,
            getPendingTxsByNonce: wallet.getPendingTxsByNonce,
            findChain,
            ALIAS_ADDRESS,
          },
          tx: { ...last.tx, gas: '0x0' },
          apiProvider: isTestnet(chain.serverId)
            ? ((wallet.fakeTestnetOpenapi as unknown) as any)
            : wallet.openapi,
        });
        const ctx = await formatSecurityEngineContext({
          type: 'transaction',
          actionData: parsedTransactionActionData,
          requireData: actionRequireData,
          chainId: chain.serverId,
          isTestnet: isTestnet(chain.serverId),
          provider: { getTimeSpan, hasAddress: wallet.hasAddress },
        });
        engineResult = await wallet.executeSecurityEngine(ctx);
      }
      return {
        parsedTransactionActionData,
        actionRequireData,
        engineResult,
        parsedTransactionActionDataList,
        actionRequireDataList,
        engineResultList,
      };
    } catch (e) {
      return undefined;
    }
  }

  static async prepareContext(params: {
    wallet: WalletControllerType;
    account: Account;
    txs: Tx[];
    enableSecurityEngine?: boolean;
    gasSelection?: GasSelectionOptions;
    config?: SignerConfig;
  }): Promise<PreparedContext> {
    const {
      wallet,
      account,
      txs,
      enableSecurityEngine,
      gasSelection,
      config,
    } = params;
    const chainId = txs[0].chainId;
    const chain = findChain({ id: chainId })!;
    // The local txs the batch's nonce and pre-exec pending list follow.
    const pendingTxScope = resolveInternalPendingScope({
      ga: config?.ga,
      isSpeedUp: (txs[0] as any)?.isSpeedUp,
      isCancel: (txs[0] as any)?.isCancel,
    });
    const customGasPrice = computeCustomGasPrice({
      txs,
      flags: gasSelection?.flags,
      lastSelection: gasSelection?.lastSelection,
    });

    const preparedBlock = isHyperEvmChain(chain.id)
      ? undefined
      : wallet.requestETHRpc<BlockInfo>(
          {
            method: 'eth_getBlockByNumber',
            params: ['latest', false],
          },
          chain.serverId
        );

    const [
      _,
      gasList,
      { median: gasPriceMedian },
      gasTokenBalanceInfo,
      hasCustomChainRPC,
      baseRecommendNonce,
    ] = await Promise.all([
      wallet.syncDefaultRPC().catch(() => {}),
      wallet.gasMarketV2({
        chain,
        tx: txs[0],
        customGas: customGasPrice > 0 ? customGasPrice : undefined,
      }),
      wallet.openapi.gasPriceStats(chain.serverId),
      getGasTokenBalance({
        wallet,
        chainId: chain.id,
        address: account.address,
      }),
      wallet.hasCustomRPC(chain.enum),
      // base nonce for the batch (align with MiniSignTx)
      wallet.getRecommendNonce({
        from: account.address,
        chainId: chain.id,
        scope: pendingTxScope,
      }),
    ]);

    // Reassigned after gas estimation when the Tempo protocol fallback (OUSD)
    // is the token the chain will actually charge.
    let nativeTokenBalance = gasTokenBalanceInfo.rawBalance;
    let gasToken = gasTokenBalanceInfo.token;
    const gasTokenDecimals = gasToken.decimals || 18;
    const checkTxValueInBalance = !isTempoChain(chain.serverId);
    const txFeeToken = isTempoChain(chain.serverId)
      ? (((txs[0] as unknown) as TxWithTempoExtras<Tx>)?.feeToken as
          | string
          | undefined)
      : undefined;
    let tempoPreferredFeeTokenId = isTempoChain(chain.serverId)
      ? txFeeToken || gasToken.tokenId
      : undefined;

    const noCustomRPC = !hasCustomChainRPC;

    const selectedGas = selectInitialGas({
      gasList,
      flags: gasSelection?.flags,
      lastSelection: gasSelection?.lastSelection,
      customGasPrice,
    });

    let nativeTokenPrice: number | undefined = undefined;
    const is1559Capable = !!(
      chain.eip?.['1559'] &&
      (!account.type || SUPPORT_1559_KEYRING_TYPE.includes(account.type as any))
    );
    const maxPriorityFee = calcMaxPriorityFee(
      gasList as any,
      selectedGas as any,
      chain.id,
      false
    );

    const tempTxs: Tx[] = txs.map((e, index) => {
      const normalizedTx = normalizeTxParams(e) as TxWithTempoExtras<Tx>;
      return buildMiniSignPreExecTx({
        tx: normalizedTx,
        chainId,
        chainServerId: chain.serverId,
        gas: normalizedTx.gas || e.gasLimit || '',
        nonce:
          normalizedTx.nonce ||
          intToHex(new BigNumber(baseRecommendNonce).plus(index).toNumber()),
        gasPrice: intToHex(selectedGas.price),
        is1559Capable,
        maxPriorityFee,
      }) as Tx;
    });

    // Pending txs before the batch's first nonce simulate ahead of it; with a
    // preset nonce that is the caller's nonce, not the recommended one.
    const pending_tx_list_promise = getPendingTxs({
      recommendNonce: tempTxs[0]?.nonce || baseRecommendNonce,
      wallet,
      address: account.address,
      chainId: txs[0].chainId,
      scope: pendingTxScope,
    });

    const preExecProcess = async (index: number) => {
      const buildTx = tempTxs[index];

      const preparedHistoryGasUsed = isEthTransfer(buildTx)
        ? undefined
        : wallet.openapi.historyGasUsed({
            tx: buildHistoryGasUsedTx(buildTx as TxWithTempoExtras<Tx>),
            user_addr: buildTx.from,
          });

      const transferGas = prepareTransferGas(buildTx, (data) =>
        wallet.requestETHRpc<string>(data, chain.serverId)
      );
      const preExecResult = await wallet.openapi.preExecTx({
        tx: buildTx,
        origin: INTERNAL_REQUEST_ORIGIN,
        address: account.address,
        updateNonce: true,
        pending_tx_list: [
          ...(await pending_tx_list_promise),
          ...tempTxs.slice(0, index),
        ],
      });

      let estimateGas = 0;

      if (preExecResult.gas.success) {
        estimateGas = preExecResult.gas.gas_limit || preExecResult.gas.gas_used;
      }

      const { gas: gasRaw, needRatio, gasUsed } = await wallet.getRecommendGas({
        transferGas: await transferGas,
        gasUsed: preExecResult.gas.gas_used,
        gas: estimateGas,
        tx: buildTx,
        chainId: chain.id,
        preparedHistoryGasUsed,
      });
      const gas = new BigNumber(gasRaw);
      if (isEthTransfer(buildTx) && !gas.gt(0)) {
        throw new Error(t('page.signTx.failToFetchGasCost'));
      }

      let gasLimit = (buildTx as any).gas || (buildTx as any).gasLimit;
      let recommendGasLimitRatio = 1;
      if (!canKeepGasLimit(buildTx, gasLimit, gas)) {
        const {
          gasLimit: _gl,
          recommendGasLimitRatio: _ratio,
        } = await calcGasLimit({
          chain,
          tx: buildTx,
          gas,
          selectedGas,
          nativeTokenBalance,
          explainTx: preExecResult,
          needRatio,
          wallet,
          preparedBlock,
          gasTokenDecimals,
          checkTxValueInBalance,
        });
        gasLimit = _gl;
        recommendGasLimitRatio = _ratio;
      }
      let L1feePromises;

      if (CAN_ESTIMATE_L1_FEE_CHAINS.includes(chain.enum)) {
        L1feePromises = wallet.fetchEstimatedL1Fee(
          {
            txParams: { ...buildTx, gas: buildTx.gas || gasLimit } as Tx,
          },
          chain.enum,
          account
        );
      }
      const gasCost = await explainGas({
        gasUsed,
        gasPrice: selectedGas.price,
        chainId: chain.id,
        nativeTokenPrice: preExecResult.native_token.price,
        wallet,
        tx: buildTx,
        gasLimit,
        account,
        preparedL1Fee: L1feePromises,
        gasTokenDecimals,
      });
      nativeTokenPrice = preExecResult.native_token.price;
      const finalTx = { ...buildTx, gas: gasLimit } as Tx;

      return {
        tx: finalTx,
        gasUsed,
        gasLimit: gasLimit!,
        recommendGasLimit: gas.toNumber(),
        recommendGasLimitRatio,
        gasCost,
        preExecResult,
        L1feeCache: L1feePromises ? await L1feePromises : undefined,
      };
    };

    const txsCalc = await Promise.all(
      txs.map((_, index) => preExecProcess(index))
    );

    if (config?.onPreExecChange && txsCalc.length) {
      config?.onPreExecChange(txsCalc[txsCalc.length - 1].preExecResult);
    }

    if (isTempoChain(chain.serverId) && txsCalc.length) {
      // One token has to cover the whole batch for the check below, so pick
      // the fallback token against the summed max gas cost.
      const chargedGasToken = await resolveTempoProtocolFallbackGasToken({
        wallet,
        address: account.address,
        chainId: chain.id,
        gasTokenBalance: gasTokenBalanceInfo,
        txFeeToken,
        maxGasCostRawAmount: txsCalc.reduce(
          (sum, item) =>
            sum.plus(new BigNumber(item.gasCost.maxGasCostRawAmount || 0)),
          new BigNumber(0)
        ),
      });
      if (chargedGasToken !== gasTokenBalanceInfo) {
        nativeTokenBalance = chargedGasToken.rawBalance;
        gasToken = chargedGasToken.token;
        tempoPreferredFeeTokenId = txFeeToken || gasToken.tokenId;
      }
    }

    const gaslessTask = computeGasless({
      wallet,
      txsCalc,
      gasPriceWei: selectedGas.price,
    });
    const gasAccountTask = computeGasAccount({ wallet, txsCalc });
    const selectedGasCostTask = SignatureSteps.computeGasCost({
      wallet,
      account,
      chainId: chain.id,
      txsCalc,
      price: selectedGas.price,
      gasTokenDecimals,
      gasCostList: txsCalc?.map((i) => i.gasCost) || undefined,
    });
    const engineResultsTask: Promise<SecurityResult | undefined> =
      enableSecurityEngine && txsCalc.length
        ? SignatureSteps.getSecurityEngineResults({
            wallet,
            account,
            chainId: chain.id,
            last: txsCalc[txsCalc.length - 1],
          })
        : Promise.resolve(undefined);

    // align with MiniSignTx: aggregate checkErrors across batch with running balance
    const checkErrors = aggregateCheckErrors({
      txsCalc,
      nativeTokenBalance,
      gasTokenDecimals,
      gasTokenId: gasToken.tokenId,
      tempoPreferredFeeTokenId,
      checkTxValueInBalance,
    });
    const isGasNotEnough = !!checkErrors?.some((e) => e.code === 3001);

    const [
      gasless,
      gasAccount,
      selectedGasCost,
      engineResults,
    ] = await Promise.all([
      gaslessTask,
      gasAccountTask,
      selectedGasCostTask,
      engineResultsTask,
    ]);

    return {
      chainId: chain.id,
      is1559: !!chain.eip?.['1559'],
      gasList,
      gasPriceMedian,
      selectedGas,
      selectedGasCost,
      txsCalc,
      nativeTokenPrice,
      nativeTokenBalance,
      gasToken,
      tempoPreferredFeeTokenId,
      checkErrors,
      gasless,
      gasAccount,
      engineResults,
      isGasNotEnough,
      noCustomRPC,
    };
  }

  static async refreshOnGasChange(params: {
    wallet: WalletControllerType;
    account: Account;
    chainId: number;
    is1559Capable: boolean;
    gasList: GasLevel[];
    txsCalc: CalcItem[];
    newGas: GasLevel;
    nativeTokenBalance?: string;
    gasToken?: PreparedContext['gasToken'];
    tempoPreferredFeeTokenId?: string;
  }): Promise<
    Pick<
      PreparedContext,
      | 'txsCalc'
      | 'checkErrors'
      | 'gasless'
      | 'gasAccount'
      | 'gasList'
      | 'isGasNotEnough'
      | 'selectedGasCost'
    >
  > {
    const {
      wallet,
      account,
      chainId,
      is1559Capable,
      gasList,
      txsCalc,
      newGas,
      nativeTokenBalance,
      gasToken,
      tempoPreferredFeeTokenId,
    } = params;
    const chain = findChain({ id: chainId })!;
    const gasTokenDecimals = gasToken?.decimals || 18;
    const checkTxValueInBalance = !isTempoChain(chain.serverId);
    const maxPriorityFee = calcMaxPriorityFee(
      gasList as any,
      newGas as any,
      chain.id,
      true
    );
    let newGasList = gasList;
    if (newGas.level === 'custom') {
      newGasList = (gasList || []).map((item) => {
        if (item.level === 'custom') return newGas;
        return item;
      });
    }

    const nextCalc: CalcItem[] = await recomputeExplainForCalcItems({
      wallet,
      chainId,
      is1559Capable,
      gasList,
      txsCalc,
      newGas,
      account,
      gasTokenDecimals,
    });

    const gaslessTask = computeGasless({
      wallet,
      txsCalc: nextCalc,
      gasPriceWei: newGas.price,
    });
    const gasAccountTask = computeGasAccount({ wallet, txsCalc: nextCalc });
    const selectedGasCostTask = SignatureSteps.computeGasCost({
      wallet,
      account,
      chainId: chain.id,
      txsCalc: nextCalc,
      price: newGas.price,
      gasTokenDecimals,
    });

    // lightweight re-validation: recompute gas warnings using cached balance
    const checkErrors = aggregateCheckErrors({
      txsCalc: nextCalc,
      nativeTokenBalance,
      gasTokenDecimals,
      gasTokenId: gasToken?.tokenId,
      tempoPreferredFeeTokenId,
      checkTxValueInBalance,
    });
    const isGasNotEnough = !!checkErrors?.some((e) => e.code === 3001);

    const [gasless, gasAccount, selectedGasCost] = await Promise.all([
      gaslessTask,
      gasAccountTask,
      selectedGasCostTask,
    ]);

    return {
      txsCalc: nextCalc,
      checkErrors,
      gasless,
      gasAccount,
      gasList: newGasList,
      isGasNotEnough,
      selectedGasCost,
    };
  }

  static async computeGasCost(params: {
    wallet: WalletControllerType;
    account: Account;
    chainId: number;
    txsCalc: CalcItem[];
    price: string | number;
    gasTokenDecimals?: number;
    gasCostList?: {
      gasCostUsd: BigNumber;
      gasCostAmount: BigNumber;
      maxGasCostAmount: BigNumber;
      gasCostRawAmount?: BigNumber;
      maxGasCostRawAmount?: BigNumber;
    }[];
  }): Promise<{
    gasCostUsd: BigNumber;
    gasCostAmount: BigNumber;
    maxGasCostAmount: BigNumber;
    gasCostRawAmount: BigNumber;
    maxGasCostRawAmount: BigNumber;
  }> {
    const {
      wallet,
      account,
      chainId,
      txsCalc,
      price,
      gasCostList,
      gasTokenDecimals = 18,
    } = params;
    let res = gasCostList;
    if (!res) {
      res = await Promise.all(
        txsCalc.map((item) =>
          explainGas({
            gasUsed: item.gasUsed,
            gasPrice: price,
            chainId,
            nativeTokenPrice: item.preExecResult.native_token.price || 0,
            tx: item.tx,
            wallet,
            gasLimit: item.gasLimit,
            account: account,
            gasTokenDecimals,
          })
        )
      );
    }
    const totalCost = res.reduce<{
      gasCostUsd: BigNumber;
      gasCostAmount: BigNumber;
      maxGasCostAmount: BigNumber;
      gasCostRawAmount: BigNumber;
      maxGasCostRawAmount: BigNumber;
    }>(
      (sum, item) => {
        sum.gasCostAmount = sum.gasCostAmount.plus(item.gasCostAmount);
        sum.gasCostUsd = sum.gasCostUsd.plus(item.gasCostUsd);

        sum.maxGasCostAmount = sum.maxGasCostAmount.plus(item.maxGasCostAmount);
        sum.gasCostRawAmount = sum.gasCostRawAmount.plus(
          item.gasCostRawAmount || 0
        );
        sum.maxGasCostRawAmount = sum.maxGasCostRawAmount.plus(
          item.maxGasCostRawAmount || 0
        );
        return sum;
      },
      {
        gasCostUsd: new BigNumber(0),
        gasCostAmount: new BigNumber(0),
        maxGasCostAmount: new BigNumber(0),
        gasCostRawAmount: new BigNumber(0),
        maxGasCostRawAmount: new BigNumber(0),
      }
    );
    return totalCost;
  }
  static async sendBatch(params: {
    wallet: WalletControllerType;
    chainServerId: string;
    txsCalc: CalcItem[];
    selectedGas: GasLevel | null;
    options: SendOptions;
    onSendedTx: (prams: { hash: string; idx: number }) => void;
    account: Account;
    retry?: boolean;
    shouldPause?: (idx: number, signedCount: number) => boolean;
  }): Promise<
    | { txHash: string }[]
    | {
        error?: {
          status: 'REJECTED' | 'FAILED';
          content: string;
          description: string;
        };
        paused?: false;
      }
    | {
        paused: true;
        partial: { txHash: string }[];
        currentIndex: number;
      }
  > {
    const {
      wallet,
      chainServerId,
      txsCalc,
      options,
      onSendedTx,
      retry: isRetry,
      account,
      shouldPause,
    } = params;
    let i = 0;

    const {
      getRetryTxType,
      retryTxReset,
      getRetryTxRecommendNonce,
      setRetryTxRecommendNonce,
    } = wallet;

    if (!isRetry) {
      retryTxs = [];
      await retryTxReset();
    } else {
      if (!retryTxs.length) {
        retryTxs = txsCalc.map((e) => e.tx);
      }
    }

    try {
      const txHashes: { txHash: string }[] = [];
      // The first tx sent again in this retry takes the retry nonce and the
      // ones after it follow in order, so no two share a nonce.
      let firstRetryIndex: number | null = null;
      for (; i < txsCalc.length; i++) {
        if (shouldPause?.(i, txHashes.length)) {
          return {
            paused: true,
            partial: txHashes,
            currentIndex: i,
          };
        }
        if (txsCalc[i].hash) {
          continue;
        }
        let tx = txsCalc[i].tx;
        if (isRetry) {
          tx = retryTxs[i];
          if (firstRetryIndex === null) {
            firstRetryIndex = i;
          }

          const retryType = await getRetryTxType();
          switch (retryType) {
            case 'nonce': {
              const recommendNonce = await getRetryTxRecommendNonce();
              tx.nonce = intToHex(
                new BigNumber(recommendNonce)
                  .plus(i - firstRetryIndex)
                  .toNumber()
              );
              break;
            }

            case 'gasPrice': {
              if (tx.gasPrice) {
                tx.gasPrice = `0x${new BigNumber(
                  new BigNumber(tx.gasPrice, 16).times(1.3).toFixed(0)
                ).toString(16)}`;
              }
              if (tx.maxFeePerGas) {
                tx.maxFeePerGas = `0x${new BigNumber(
                  new BigNumber(tx.maxFeePerGas, 16).times(1.3).toFixed(0)
                ).toString(16)}`;
              }
              break;
            }

            default:
              break;
          }
          const tmp = [...retryTxs];
          tmp[i] = { ...tx };
          retryTxs = tmp;
        }
        let sig: string | undefined;
        if (options?.isGasAccount) {
          sig = (await wallet.getGasAccountSig()).sig;
        }

        const result = await sendTransaction({
          tx,
          chainServerId,
          wallet,
          pushType: options?.pushType || 'default',
          isGasLess: !!options?.isGasLess,
          isGasAccount: !!options?.isGasAccount,
          ga: options?.ga,
          session: options?.session,
          sig,
          preExecResult: txsCalc[i]?.preExecResult,
          account,
        });
        onSendedTx?.({ hash: result.txHash, idx: i });
        txHashes.push({ ...result });
      }

      retryTxReset();
      return txHashes;
    } catch (e) {
      const msg = (e as any)?.message || (e as any)?.name || 'unknown error';
      retryTxReset();
      const tx = txsCalc?.[i]?.tx;
      if (
        !(
          isLedgerLockError(msg) ||
          isLedgerConnectionRecoverableError(msg) ||
          isOneKeyDisconnectError(e)
        )
      ) {
        try {
          await setRetryTxRecommendNonce({
            from: tx.from,
            chainId: tx.chainId,
            nonce: tx.nonce,
            scope: resolveInternalPendingScope({
              ga: options?.ga,
              isSpeedUp: (tx as any)?.isSpeedUp,
              isCancel: (tx as any)?.isCancel,
            }),
          });
        } catch (error) {
          console.error(
            'useBatchSignTxTask setRetryTxRecommendNonce error',
            error
          );
        }

        // return { errorText: msg };
      }
      // return { errorText: '' };
      const _status = e.name === 'UserRejected' ? 'REJECTED' : 'FAILED';

      return {
        error: {
          status: _status,
          content:
            _status === 'REJECTED'
              ? t('page.signFooterBar.ledger.txRejected')
              : t('page.signFooterBar.qrcode.txFailed'),
          description: msg,
        },
      };
    }
  }

  static toCtxFromPrepared(params: {
    prepared: PreparedContext;
    txs: Tx[];
    open: boolean;
    switchGasAccount?: boolean;
  }): SignerCtx {
    const { prepared, txs, open, switchGasAccount } = params;
    return {
      fingerprint: buildFingerprint(txs),
      open,
      mode: 'ui',
      txs,
      gasMethod: switchGasAccount ? 'gasAccount' : 'native',
      useGasless: false,
      ...prepared,
    };
  }

  static async prefetchCore(params: {
    wallet: WalletControllerType;
    account: Account;
    txs: Tx[];
    enableSecurityEngine?: boolean;
    gasSelection?: GasSelectionOptions;
    autoSwitchGasAccount?: boolean;
    config: SignerConfig;
  }): Promise<SignerCtx> {
    const {
      wallet,
      account,
      txs,
      enableSecurityEngine,
      gasSelection,
      config,
      autoSwitchGasAccount = true,
    } = params;
    // Fired alongside prepareContext so the result is ready before the user acts.
    const isBlockedPromise = SignatureSteps.checkBlockedAddress({
      wallet,
      txs,
    });
    const prepared = await SignatureSteps.prepareContext({
      wallet,
      account,
      txs,
      enableSecurityEngine,
      gasSelection,
      config,
    });

    let switchGasAccount = false;
    if (autoSwitchGasAccount && prepared.txsCalc?.length) {
      const gasAccountSupported =
        !!prepared.gasAccount?.balance_is_enough &&
        !prepared.gasAccount.chain_not_support &&
        !!prepared.gasAccount.is_gas_account &&
        !(prepared.gasAccount as any).err_msg;
      const shouldCheckGasAccount =
        prepared.isGasNotEnough && gasAccountSupported;

      if (shouldCheckGasAccount) {
        const chain = findChain({
          id: prepared.txsCalc[0]?.tx.chainId,
        })!;
        const hasCustomRPC = await wallet.hasCustomRPC(chain?.enum);
        if (!hasCustomRPC) {
          switchGasAccount = true;
        }
      }
    }

    return {
      ...SignatureSteps.toCtxFromPrepared({
        prepared,
        txs,
        open: false,
        switchGasAccount,
      }),
      isBlocked: await isBlockedPromise,
    };
  }

  // Same rule as SignTx: neither sender nor receiver may be blocked.
  static async checkBlockedAddress(params: {
    wallet: WalletControllerType;
    txs: Tx[];
  }) {
    const { wallet, txs } = params;
    try {
      // Background caches the answer, so the sign-time check reuses it.
      return await wallet.hasBlockedAddress(
        txs.flatMap((tx) => [tx.from, tx.to])
      );
    } catch (e) {
      // Same as SignTx: don't block signing when the check itself fails.
      return false;
    }
  }

  static async openUICore(params: {
    wallet: WalletControllerType;
    account: Account;
    txs: Tx[];
    enableSecurityEngine?: boolean;
    gasSelection?: GasSelectionOptions;
    existing?: SignerCtx | Promise<SignerCtx>;
    config: SignerConfig;
  }): Promise<SignerCtx> {
    const {
      wallet,
      account,
      txs,
      enableSecurityEngine,
      gasSelection,
      config,
      existing,
    } = params;
    const fp = buildFingerprint(txs);
    let ctx: SignerCtx;
    const existingCtx = existing && (await existing);
    if (!existingCtx || existingCtx.fingerprint !== fp) {
      ctx = await SignatureSteps.prefetchCore({
        wallet,
        account,
        txs,
        enableSecurityEngine,
        gasSelection,
        config,
      });
    } else {
      ctx = existingCtx;
    }
    ctx = { ...ctx, open: true };
    if (enableSecurityEngine && !ctx.engineResults && ctx.txsCalc?.length) {
      try {
        const last = ctx.txsCalc[ctx.txsCalc.length - 1];
        const results = await SignatureSteps.getSecurityEngineResults({
          wallet,
          account,
          chainId: ctx.chainId,
          last: last as any,
        });
        ctx = { ...ctx, engineResults: results };
      } catch (err) {
        console.error('getSecurityEngineResults err', err);
      }
    }
    return ctx;
  }

  static async updateGasCore(params: {
    wallet: WalletControllerType;
    ctx: SignerCtx;
    gas: GasLevel;
    account: Account;
  }): Promise<SignerCtx> {
    const { wallet, ctx, gas, account } = params;
    const {
      txsCalc,
      gasList,
      chainId,
      is1559,
      nativeTokenBalance,
      gasToken,
      tempoPreferredFeeTokenId,
    } = ctx;
    const updated = await SignatureSteps.refreshOnGasChange({
      wallet,
      account,
      chainId,
      is1559Capable: !!is1559,
      gasList,
      txsCalc: txsCalc as any,
      newGas: gas,
      nativeTokenBalance,
      gasToken,
      tempoPreferredFeeTokenId,
    });
    return {
      ...ctx,
      selectedGas: gas,
      ...updated,
    };
  }

  static async sendCore(params: {
    wallet: WalletControllerType;
    chainServerId: string;
    ctx: SignerCtx;
    config: SignerConfig;
    onSendedTx: (prams: { hash: string; idx: number }) => void;
    retry?: boolean;
    shouldPause?: (idx: number, signedCount: number) => boolean;
  }): Promise<
    | {
        txHash: string;
      }[]
    | {
        error?: {
          status: 'REJECTED' | 'FAILED';
          content: string;
          description: string;
        };
        paused?: false;
      }
    | { paused: true; partial: { txHash: string }[]; currentIndex: number }
  > {
    const { wallet, chainServerId, ctx, config, onSendedTx, retry } = params;
    const { txs, txsCalc, selectedGas, gasMethod, useGasless } = ctx;
    const res = await SignatureSteps.sendBatch({
      wallet,
      chainServerId,
      txsCalc: txsCalc,
      selectedGas: selectedGas!,
      options: {
        isGasLess: !!useGasless,
        isGasAccount: gasMethod === 'gasAccount',
        ga: config?.ga,
        session: config?.session,
        pushType: normalizeTxParams(txs[0])?.swapPreferMEVGuarded
          ? 'mev'
          : 'default',
      },
      onSendedTx,
      retry,
      account: config.account,
      shouldPause: params.shouldPause,
    });

    return res;
  }
}
