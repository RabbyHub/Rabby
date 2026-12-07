import {
  stripHexPrefix,
  isValidPrivate,
  addHexPrefix,
  toChecksumAddress,
} from '@ethereumjs/util';
import { ethErrors } from 'eth-rpc-errors';
import { SignTypedDataVersion, TypedDataUtils } from '@metamask/eth-sig-util';
import { KEYRING_IMPORT_EXPIRED } from '@/constant/message';
import { ethers, Contract } from 'ethers';
import {
  capitalize,
  groupBy,
  isEqual,
  last,
  omit,
  pick,
  sortBy,
  truncate,
  uniq,
} from 'lodash';
import abiCoder, { AbiCoder } from 'web3-eth-abi';
import {
  keyringService,
  preferenceService,
  removedTokensService,
  notificationService,
  permissionService,
  sessionService,
  openapiService,
  pageStateCacheService,
  transactionHistoryService,
  transactionsService,
  contactBookService,
  currencyService,
  signTextHistoryService,
  whitelistService,
  bunkerService,
  moverService,
  swapService,
  RPCService,
  unTriggerTxCounter,
  securityEngineService,
  transactionBroadcastWatchService,
  RabbyPointsService,
  HDKeyRingLastAddAddrTimeService,
  bridgeService,
  gasAccountService,
  uninstalledService,
  OfflineChainsService,
  perpsService,
  feedbackService,
} from 'background/service';
import type { GasAccountServiceStore } from 'background/service/gasAccount';
import extensionUpdateService from 'background/service/extensionUpdate';
import {
  clearWalletConnectTransportError,
  getWalletConnectTransportErrorCode,
  reportWalletConnectTransportError,
} from 'background/utils/walletconnectTransportError';
import buildinProvider, {
  EthereumProvider,
} from 'background/utils/buildinProvider';
import { openIndexPage } from 'background/webapi/tab';
import { CacheState } from 'background/service/pageStateCache';
import { DisplayedKeryring, KeyringService } from 'background/service/keyring';
import providerController from './provider/controller';
import BaseController from './base';
import {
  KEYRING_WITH_INDEX,
  EVENTS,
  BRAND_ALIAN_TYPE_TEXT,
  WALLET_BRAND_CONTENT,
  CHAINS_ENUM,
  KEYRING_TYPE,
  INTERNAL_REQUEST_SESSION,
  DARK_MODE_TYPE,
  KEYRING_CLASS,
  DBK_CHAIN_ID,
  DBK_NFT_CONTRACT_ADDRESS,
  CORE_KEYRING_TYPES,
} from 'consts';
import { ERC20ABI, ERC721ABI, SeaportABI } from 'consts/abi';
import {
  Account,
  IHighlightedAddress,
  UnlockPreferredMethod,
} from '../service/preference';
import { ConnectedSite } from '../service/permission';
import {
  TokenItem,
  Tx,
  TxHistoryResult,
  NFTDetail,
  BridgeHistory,
  getOpenapiStore,
  patchOpenapiStore,
} from '../service/openapi';
import {
  ContextActionData,
  ContractAddress,
  UserData,
} from '@rabby-wallet/rabby-security-engine/dist/rules';
import DisplayKeyring from '../service/keyring/display';
import provider from './provider';
import { WalletConnectKeyring } from '@rabby-wallet/eth-walletconnect-keyring';
import eventBus from '@/eventBus';
import {
  setPageStateCacheWhenPopupClose,
  isSameAddress,
  setPopupIcon,
} from 'background/utils';
import { handleGasAccountLoginSuccess as syncGasAccountLoginSuccess } from '../utils/gasAccountLogin';
import {
  extractValidAppChainBalance,
  extractValidEvmBalance,
  isMissingChainError,
  mergeBalanceWithFallback,
  PartialBalanceError,
} from './walletUtils/balanceFallback';
import {
  discoverGasAccountRuntimeState,
  GAS_ACCOUNT_DISCOVERY_TOP_BALANCE_ACCOUNT_LIMIT,
} from '../utils/gasAccountDiscovery';
import GnosisKeyring, {
  TransactionBuiltEvent,
  TransactionConfirmedEvent,
} from '../service/keyring/eth-gnosis-keyring';
import KeystoneKeyring, {
  AcquireMemeStoreData,
  MemStoreDataReady,
} from '../service/keyring/eth-keystone-keyring';
import WatchKeyring from '@rabby-wallet/eth-watch-keyring';
import {
  generateAliasName,
  isFullVersionAccountType,
  isSameAccount,
} from '@/utils/account';
import BigNumber from 'bignumber.js';
import * as Sentry from '@sentry/browser';
import PQueue from 'p-queue';
import { ProviderRequest } from './provider/type';
import { QuoteResult } from '@rabby-wallet/rabby-swap/dist/quote';
import type {
  PersistedStoreKey,
  PersistedStoreMap,
  PersistedStorePatch,
  PersistedStoreSnapshot,
} from '@/types/persistedStore';
import {
  getPersistStoreOrigin,
  getPersistStoreRevision,
} from 'background/utils/persistStore';

import transactionWatcher from '../service/transactionWatcher';
import Safe from '@rabby-wallet/gnosis-sdk';
import { Chain } from '@/types/chain';
import {
  decodeFunctionResult,
  encodeFunctionData,
  fromHex,
  isAddress,
  parseAbi,
  zeroAddress,
} from 'viem';
import {
  ensureChainListValid,
  findChain,
  findChainByEnum,
  findChainByID,
  findChainByServerID,
  getChainList,
} from '@/utils/chain';
import { cached } from '../utils/cache';
import { createSafeService } from '../utils/safe';
import { OpenApiService } from '@rabby-wallet/rabby-api';
import { autoLockService } from '../service/autoLock';
import { t } from 'i18next';
import {
  broadcastChainChanged,
  createWeb3Provider,
  getWeb3Provider,
  web3AbiCoder,
} from './utils';
import { CoboSafeAccount } from '@/utils/cobo-agrus-sdk/cobo-agrus-sdk';
import CoboArgusKeyring from '../service/keyring/eth-cobo-argus-keyring';
import { GET_WALLETCONNECT_CONFIG, allChainIds } from '@/utils/walletconnect';
import { estimateL1Fee } from '@/utils/l2';
import HdKeyring from '@rabby-wallet/eth-hd-keyring';
import CoinbaseKeyring from '@rabby-wallet/eth-coinbase-keyring/dist/coinbase-keyring';
import {
  customTestnetService,
  fakeTestnetOpenapi,
} from '../service/customTestnet';
import { getKeyringBridge, hasBridge } from '../service/keyring/bridge';
import { syncChainService } from '../service/syncChain';
import { BALANCE_LOADING_CONFS } from '@/constant/timeout';
import { IExtractFromPromise } from '@/ui/utils/type';
import { Wallet, thirdparty } from '@ethereumjs/wallet';
import { BridgeRecord } from '../service/bridge';
import { TokenSpenderPair } from '@/types/permit2';
import {
  summarizeRevoke,
  ApprovalSpenderItemToBeRevoked,
  decodePermit2GroupKey,
} from '@/utils/approve';
import { appIsProd, isManifestV3 } from '@/utils/env';
import {
  buildTempoBatchTransaction,
  getTxMatchData,
  shouldUseTempoBatchTransaction,
} from '@/utils/tempo';
import { getRecommendGas, getRecommendNonce } from './walletUtils/sign';
import { scanExposure } from '../utils/exposure';
import type { MoveChoice } from '../service/mover';
import { bootWallet } from './walletUtils/boot';
import { addCustomTestnetFromApproval } from './walletUtils/addChain';
import {
  disableExtraFeeProtection,
  enableExtraFeeProtection,
} from './walletUtils/extraFeeProtection';
import {
  assertApprovalSigningBinding,
  signForWaitingApproval,
} from './walletUtils/approvalSigning';
import { gasMarketV2 as loadGasMarketV2 } from '../service/gasMarket';
import {
  cancelAllSignTxPreparations,
  getSignTxPreparationGas,
  getSignTxPreparation,
} from '../service/signTxPreparation';
import { hasBlockedAddress } from '../service/blockedAddress';
import { waitSignComponentAmounted } from '@/utils/signEvent';
import pRetry from 'p-retry';
import Browser, { Windows } from 'webextension-polyfill';
import { hashSafeMessage } from '@safe-global/protocol-kit';
import { userGuideService } from '../service/userGuide';
import { metamaskModeService } from '../service/metamaskModeService';
import { bgRetryTxMethods } from '../utils/errorTxRetry';
import {
  BridgeTxHistoryItem,
  SendNftTxHistoryItem,
  SendTxHistoryItem,
  SwapTxHistoryItem,
} from '../service/transactionHistory';

import { Seaport } from '@opensea/seaport-js';
import { OrderComponents } from '@opensea/seaport-js/lib/types';
import { CROSS_CHAIN_SEAPORT_V1_6_ADDRESS } from '@opensea/seaport-js/lib/constants';
import {
  calcMinReceiveAmount,
  getNFTTradingCurrency,
  NFTOrderVerifyError,
  reportNFTOrderVerifyError,
  verifyAcceptOfferTx,
} from '@/utils/nftVerify';
import { buildCreateListingTypedData } from '@/utils/nft';
import { http } from '../utils/http';
import { getPerpsSDK } from '@/ui/views/Perps/sdkManager';
import { GNOSIS_SUPPORT_CHAINS } from '@rabby-wallet/gnosis-sdk/dist/api';
import { syncDbService } from '@/db/services/syncDbService';
import { historyDbService } from '@/db/services/historyDbService';
import { tokenDbService } from '@/db/services/tokenDbService';
import { defiDbService } from '@/db/services/defiDbService';
import { appChainDbService } from '@/db/services/appChainDbService';
import { balanceDbService } from '@/db/services/balanceDbService';
import { perpsHomeBalanceDbService } from '@/db/services/perpsHomeBalanceDbService';
import {
  canCachePerpsHomeBalance,
  PerpsHomeAccount,
  PerpsHomeAmount,
} from '@/db/schema/perpsHomeBalance';
import { nftDbService } from '@/db/services/nftDbService';
import { BALANCE_SYNC_SCENE, CACHE_VALID_DURATION } from '@/db/constants';
import { assertGasAccountSignText } from '@/utils/gasAccount';
import {
  BalanceCacheData,
  normalizeBalanceCacheData,
} from '@/db/schema/balance';

type ScreenshotFeedbackPageInfo = {
  uiType?: string;
  pageUrl?: string;
  routePath?: string;
  userAgent?: string;
  userAgentData?: {
    brands?: { brand: string; version: string }[];
    fullVersionList?: { brand: string; version: string }[];
    mobile?: boolean;
    platform?: string;
    platformVersion?: string;
    uaFullVersion?: string;
  };
  language?: string;
  platform?: string;
  viewport?: {
    width: number;
    height: number;
    dpr: number;
  };
  screen?: {
    width: number;
    height: number;
    availWidth: number;
    availHeight: number;
  };
};

type ScreenshotFeedbackExtra = {
  currentScreen?: string;
  pageInfo?: ScreenshotFeedbackPageInfo;
  appVersionText: string;
  appVersion: string;
  appBuildNumber: string;
  appBuildRevision: string;
  applicationId?: string;
  extensionVersion: string;
  extensionName?: string;
  totalBalanceText?: string;
  myFirstAddress?: string;
  myFirstImportedAddress?: string;
  myCurrentAddress?: string;
  mySceneAddresses?: Record<string, string>;
  systemName?: string;
  systemVersion?: string;
  deviceModel?: string;
  manufacturer?: string;
  userAgent?: string;
  language?: string;
  platform?: string;
  themeMode?: DARK_MODE_TYPE;
};

type PostUserFeedbackParams = {
  content: string;
  image: string;
  pageInfo?: ScreenshotFeedbackPageInfo;
  totalBalanceText?: string;
  /**
   * Addresses are only attached when the "share my addresses" checkbox is
   * ticked (it is ticked by default; the user can untick it).
   */
  includeAddress?: boolean;
};

const getSystemNameFromUserAgent = (userAgent?: string, platform?: string) => {
  const value = `${platform || ''} ${userAgent || ''}`;

  if (/windows/i.test(value)) return 'Windows';
  if (/android/i.test(value)) return 'Android';
  if (/iphone|ipad|ipod/i.test(value)) return 'iOS';
  if (/macintosh|mac os/i.test(value)) return 'macOS';
  if (/linux/i.test(value)) return 'Linux';

  return platform;
};

const getSystemVersionFromUserAgent = (userAgent?: string) => {
  if (!userAgent) return undefined;

  const windowsVersion = userAgent.match(/Windows NT ([0-9.]+)/i)?.[1];
  if (windowsVersion) return windowsVersion;

  const androidVersion = userAgent.match(/Android ([0-9.]+)/i)?.[1];
  if (androidVersion) return androidVersion;

  const iosVersion = userAgent
    .match(/(?:CPU (?:iPhone )?OS|CPU OS) ([0-9_]+)/i)?.[1]
    ?.replace(/_/g, '.');
  if (iosVersion) return iosVersion;

  const macVersion = userAgent
    .match(/Mac OS X ([0-9_]+)/i)?.[1]
    ?.replace(/_/g, '.');
  if (macVersion) return macVersion;

  return undefined;
};

const getDeviceModelFromUserAgent = (
  userAgent?: string,
  systemName?: string
) => {
  if (!userAgent) return undefined;

  if (systemName === 'iOS') {
    if (/ipad/i.test(userAgent)) return 'iPad';
    if (/iphone/i.test(userAgent)) return 'iPhone';
    if (/ipod/i.test(userAgent)) return 'iPod';
  }

  if (systemName === 'macOS') return 'Mac';
  if (systemName === 'Windows') return 'Windows PC';

  const androidModel = userAgent
    .match(/Android [^;]+;\s*([^;)]+?)(?:\s+Build\/|;|\))/i)?.[1]
    ?.trim();
  if (androidModel) return androidModel;

  return undefined;
};

const inferManufacturer = (params: {
  deviceModel?: string;
  systemName?: string;
  userAgent?: string;
}) => {
  const { deviceModel, systemName, userAgent } = params;
  const value = `${deviceModel || ''} ${userAgent || ''}`;

  if (systemName === 'iOS' || systemName === 'macOS') return 'Apple';
  if (/pixel/i.test(value)) return 'Google';
  if (/\bSM-|samsung/i.test(value)) return 'Samsung';
  if (/huawei/i.test(value)) return 'Huawei';
  if (/honor/i.test(value)) return 'Honor';
  if (/\bmi\b|redmi|xiaomi/i.test(value)) return 'Xiaomi';
  if (/oneplus/i.test(value)) return 'OnePlus';
  if (/oppo/i.test(value)) return 'OPPO';
  if (/vivo/i.test(value)) return 'vivo';
  if (/motorola|moto/i.test(value)) return 'Motorola';

  return undefined;
};

const getScreenshotFeedbackDeviceInfo = (
  pageInfo?: ScreenshotFeedbackPageInfo
) => {
  const userAgent =
    pageInfo?.userAgent ||
    (typeof navigator !== 'undefined' ? navigator.userAgent : undefined);
  const platform =
    pageInfo?.userAgentData?.platform ||
    pageInfo?.platform ||
    (typeof navigator !== 'undefined' ? navigator.platform : undefined);
  const systemName =
    pageInfo?.userAgentData?.platform ||
    getSystemNameFromUserAgent(userAgent, platform);
  const systemVersion =
    pageInfo?.userAgentData?.platformVersion ||
    getSystemVersionFromUserAgent(userAgent);
  const deviceModel = getDeviceModelFromUserAgent(userAgent, systemName);
  const manufacturer = inferManufacturer({
    deviceModel,
    systemName,
    userAgent,
  });

  return {
    deviceModel,
    manufacturer,
    systemName,
    systemVersion,
  };
};

// Matches EVM addresses (40 hex) and longer hex strings such as tx hashes
// (64 hex), since a tx hash also reveals its sender on-chain.
const SCREENSHOT_FEEDBACK_ADDRESS_REGEX = /0x[0-9a-f]{40,}/gi;

const maskScreenshotFeedbackAddresses = (value?: string) =>
  value?.replace(SCREENSHOT_FEEDBACK_ADDRESS_REGEX, '0x***');

// Routes such as /settings/address-detail?address=, /send-token?to= and
// /send-nft?to= carry addresses in the URL.
const maskScreenshotFeedbackPageInfoAddresses = (
  pageInfo?: ScreenshotFeedbackPageInfo
): ScreenshotFeedbackPageInfo | undefined => {
  if (!pageInfo) return pageInfo;

  return {
    ...pageInfo,
    pageUrl: maskScreenshotFeedbackAddresses(pageInfo.pageUrl),
    routePath: maskScreenshotFeedbackAddresses(pageInfo.routePath),
  };
};

const stashKeyrings: Record<string | number, any> = {};
let nextStashId = 1;
let oneKeyLockGeneration = 0;

const keystoneMemStoreForwarded = new WeakSet<object>();

// keyring methods the UI may invoke via requestKeyring and
// requestHDKeyringByMnemonics; anything else is rejected
const REQUEST_KEYRING_METHOD_ALLOWLIST = new Set([
  'activeAccounts',
  'cleanUp',
  'exportCurrentSignRequestIdIfExist',
  'forgetDevice',
  'getAccountInfo',
  'getAccounts',
  'getAccountsWithBrand',
  'getAddresses',
  'getAddressesViaUSB',
  'getCurrentAccounts',
  'getCurrentUsedHDPathType',
  'getFirstPage',
  'getInfoByAddress',
  'getInitialAccounts',
  'getMaxAccountLimit',
  'getNextPage',
  'indexFromAddress',
  'isReady',
  'searchDevices',
  'setCurrentUsedHDPathType',
  'setHDPathType',
  'signTransactionUrViaUSB',
  'unlock',
]);

const MAX_UNSIGNED_256_INT = new BigNumber(2).pow(256).minus(1).toString(10);

const gnosisPQueue = new PQueue({
  interval: 1000,
  intervalCap: 10,
  carryoverConcurrencyCount: false,
  concurrency: 2,
});

type DesktopPageType = 'profile' | 'perps' | 'prediction';

function getDesktopPageType(path: string): DesktopPageType {
  const normalized = path.replace(/^\//, '');
  if (normalized.startsWith('desktop/perps')) return 'perps';
  if (normalized.startsWith('desktop/prediction')) return 'prediction';
  return 'profile';
}

export class WalletController extends BaseController {
  openapi = openapiService;
  fakeTestnetOpenapi = fakeTestnetOpenapi;

  /* wallet */
  boot = bootWallet;
  isBooted = () => keyringService.isBooted();
  getSignTxPreparation = getSignTxPreparation;
  getSignTxPreparationGas = getSignTxPreparationGas;
  hasBlockedAddress = hasBlockedAddress;
  verifyPassword = (password: string) =>
    keyringService.verifyPassword(password);

  setWhitelist = async (password: string, addresses: string[]) => {
    await this.verifyPassword(password);
    whitelistService.setWhitelist(addresses);
  };

  updateWhitelistOrder = async (addresses: string[]) => {
    whitelistService.updateWhitelistOrder(addresses);
  };

  addWhitelist = async (password: string, address: string) => {
    await this.verifyPassword(password);
    whitelistService.addWhitelist(address);
  };

  removeWhitelist = async (address: string) => {
    whitelistService.removeWhitelist(address);
  };

  toggleWhitelist = async (password: string, enable: boolean) => {
    await this.verifyPassword(password);
    if (enable) {
      whitelistService.enableWhitelist();
    } else {
      whitelistService.disableWhiteList();
    }
  };

  getWhitelist = () => {
    return whitelistService.getWhitelist();
  };

  /**
   * `messages`: how many messages Rabby's history shows this address signed
   * for websites. Each one gave that site the public key. It is shown, but it
   * does not unseal: a window can write that history without the password,
   * and it only covers this copy of Rabby. The owner retires the address.
   * `historyFull`: the history is at its limit, so older messages were
   * dropped and a count of zero says little.
   * `checked`: the last network check that found nothing, with how many
   * networks answered and how many did not.
   */
  getBunkerStatus = (address: string) => {
    // `sealed`: a signature from this address would be refused right now.
    // Contract accounts are the caller's concern, as in the keyring guard.
    // `damaged`: the stored record could not be read, so nothing signs until
    // the owner replaces it with `resetBunkerRecord`.
    if (!bunkerService.isLoaded()) {
      return {
        damaged: true,
        enabled: true,
        sealed: true,
        reason: undefined,
        checked: undefined,
        messages: 0,
        historyFull: false,
      };
    }
    return {
      damaged: false,
      enabled: bunkerService.isEnabled(),
      sealed: bunkerService.isSealed(address),
      reason: bunkerService.reasonFor(address),
      checked: bunkerService.checkedFor(address),
      messages: signTextHistoryService.getHistory(address).length,
      historyFull: signTextHistoryService.isFull(),
    };
  };

  /**
   * Asks every built-in network for this address's transaction count.
   * A hit unseals the address for good, so networks and RPC URLs that a user
   * added (a website can propose them) are never asked.
   */
  scanBunkerExposure = async (address: string) => {
    const result = await scanExposure(getChainList('mainnet'), (serverId) =>
      RPCService.requestDefaultRPC({
        chainServerId: serverId,
        method: 'eth_getTransactionCount',
        params: [address, 'latest'],
      })
    );
    if (result.exposed) await bunkerService.markExposed(address, 'nonce');
    // Kept so the page can say what was checked without asking again.
    else {
      await bunkerService.markChecked(
        address,
        result.checked,
        result.failed.length
      );
    }
    return result;
  };

  /** Permanent: the address may sign again and counts as exposed for good. */
  retireBunkerAddress = async (password: string, address: string) => {
    await this.verifyPassword(password);
    await bunkerService.markExposed(address, 'retired');
  };

  /**
   * For a record that could not be read. The new record has the mode on and
   * nothing recorded: addresses used on chain are found again by a scan, and
   * the rest stay sealed until the owner unseals them or switches the mode off.
   */
  resetBunkerRecord = async (password: string) => {
    await this.verifyPassword(password);
    await bunkerService.reset();
  };

  setBunkerEnabled = async (password: string, enabled: boolean) => {
    await this.verifyPassword(password);
    await bunkerService.setEnabled(enabled);
    if (!enabled) return;
    // A Keystone request made before now would still reach the device. All
    // Keystone keyrings share one store, so any instance can cancel it.
    const Keystone = keyringService.getKeyringClassForType(
      KEYRING_CLASS.HARDWARE.KEYSTONE
    );
    new Keystone().getInteraction().cancelRequestSignature();
  };

  /**
   * Moving funds out of an exposed address. The UI sends choices only. The
   * destination and the plan stay in moverService.
   */
  moverFindDestination = async (
    password: string,
    from: string,
    accepted?: number[]
  ) => {
    await this.verifyPassword(password);
    return moverService.findDestination(from, accepted);
  };

  moverPlan = (choice: MoveChoice) => moverService.plan(choice);

  moverSend = () => moverService.send();

  moverOutcome = () => moverService.outcome();

  moverTied = (chainId: number) => moverService.tied(chainId);

  isWhitelistEnabled = () => {
    return whitelistService.isWhitelistEnabled();
  };

  requestETHRpc = <T = any>(
    data: { method: string; params: any },
    chainId: string,
    account?: Account
  ): Promise<IExtractFromPromise<T>> => {
    return providerController.ethRpc(
      {
        data,
        session: INTERNAL_REQUEST_SESSION,
        account,
      },
      chainId
    );
  };

  sendRequest = <T = any>(
    data: ProviderRequest['data'],
    options?: {
      isBuild?: boolean;
      account?: Account;
      session?: typeof INTERNAL_REQUEST_SESSION;
      approvalRequestId?: string;
    }
  ) => {
    const { isBuild = false, account, session, approvalRequestId } =
      options || {};
    if (isBuild) {
      return Promise.resolve<T>(data as T);
    }
    return provider<T>({
      data,
      session: session || INTERNAL_REQUEST_SESSION,
      account,
      onApproval: approvalRequestId
        ? (approval) =>
            this.emitEvent(EVENTS.APPROVAL_CREATED, {
              requestId: approvalRequestId,
              approval,
            })
        : undefined,
    });
  };

  resendSign = (retry?: boolean) => {
    notificationService.callCurrentRequestDeferFn(retry);
  };

  getApproval = notificationService.getApproval;
  closeNotificationWindow = notificationService.closeNotificationWindow;
  resolveApprovalFor = notificationService.resolveApprovalFor;
  rejectApprovalFor = notificationService.rejectApprovalFor;

  rejectAllApprovals = (
    options?: Parameters<typeof notificationService.rejectAllApprovals>[0]
  ) => {
    notificationService.rejectAllApprovals(options);
    notificationService.clear();
  };

  getERC20Allowance = async (
    chainServerId,
    erc20Address: string,
    contractAddress: string
  ): Promise<string> => {
    const account = await preferenceService.getCurrentAccount();
    if (!account) throw new Error(t('background.error.noCurrentAccount'));
    const chainId = findChain({
      serverId: chainServerId,
    })?.id.toString();
    if (!chainId) throw new Error(t('background.error.invalidChainId'));

    buildinProvider.currentProvider.currentAccount = account.address;
    buildinProvider.currentProvider.currentAccountType = account.type;
    buildinProvider.currentProvider.currentAccountBrand = account.brandName;
    buildinProvider.currentProvider.chainId = chainId;

    const provider = new ethers.providers.Web3Provider(
      buildinProvider.currentProvider
    );

    const contract = new Contract(erc20Address, ERC20ABI, provider);
    const amount = await contract.allowance(account.address, contractAddress);
    return amount.toString();
  };

  sendToken = async ({
    to,
    chainServerId,
    tokenId,
    rawAmount,
    $ctx,
  }: {
    to: string;
    chainServerId: string;
    tokenId: string;
    rawAmount: string;
    $ctx?: any;
  }) => {
    const account = await preferenceService.getCurrentAccount();
    if (!account) throw new Error(t('background.error.noCurrentAccount'));
    const chain = findChain({
      serverId: chainServerId,
    });
    const chainId = chain?.id;
    if (!chainId) throw new Error(t('background.error.invalidChainId'));
    const params: Record<string, any> = {
      chainId: chain.id,
      from: account!.address,
      to: tokenId,
      value: '0x0',
      data: ((abiCoder as unknown) as AbiCoder).encodeFunctionCall(
        {
          name: 'transfer',
          type: 'function',
          inputs: [
            {
              type: 'address',
              name: 'to',
            },
            {
              type: 'uint256',
              name: 'value',
            },
          ],
        },
        [toChecksumAddress(to), rawAmount]
      ),
      isSend: true,
    };
    const isNativeToken = tokenId === chain.nativeTokenAddress;

    if (isNativeToken) {
      params.to = to;
      delete params.data;
      params.value = addHexPrefix(
        ((abiCoder as unknown) as AbiCoder).encodeParameter(
          'uint256',
          rawAmount
        )
      );
    }

    return await this.sendRequest<string>({
      method: 'eth_sendTransaction',
      params: [params],
      $ctx,
    });
  };

  getSafeVersion = async ({
    address,
    networkId,
  }: {
    address: string;
    networkId: string;
  }) => {
    const account = await preferenceService.getCurrentAccount();
    if (!account) {
      throw new Error(t('background.error.noCurrentAccount'));
    }
    const currentProvider = new EthereumProvider();
    currentProvider.currentAccount = account.address;
    currentProvider.currentAccountType = account.type;
    currentProvider.currentAccountBrand = account.brandName;
    currentProvider.chainId = networkId;

    return Safe.getSafeVersion({
      address,
      provider: new ethers.providers.Web3Provider(currentProvider) as any,
    });
  };

  getBasicSafeInfo = async ({
    address,
    networkId,
  }: {
    address: string;
    networkId: string;
  }) => {
    const safe = await createSafeService({ address, networkId });
    return safe.getBasicSafeInfo();
  };

  gasTopUp = async (params: {
    to: string;
    chainServerId: string;
    tokenId: string;
    rawAmount: string;
    gasPrice?: string;
    $ctx?: any;
    toChainId: string;
    toTokenAmount: string;
    fromTokenAmount: string;
    gasTokenSymbol: string;
    paymentTokenSymbol: string;
    fromUsdValue: number;
  }) => {
    const {
      gasTokenSymbol,
      paymentTokenSymbol,
      fromUsdValue,
      toChainId,
      fromTokenAmount,
      toTokenAmount,
      ...others
    } = params;

    const account = await preferenceService.getCurrentAccount();
    if (!account) throw new Error(t('background.error.noCurrentAccount'));
    const txId = await this.sendToken(others);

    const postGasStationOrder = async () =>
      await this.openapi.postGasStationOrder({
        userAddr: account.address,
        fromChainId: others.chainServerId,
        fromTxId: txId,
        toChainId: toChainId,
        toTokenAmount,
        fromTokenId: others.tokenId,
        fromTokenAmount: fromTokenAmount,
        fromUsdValue,
      });

    try {
      await postGasStationOrder();
    } catch (error) {
      try {
        await postGasStationOrder();
      } catch (error) {
        // Params go in extra, not the message: beforeSend keeps a token id
        // only in a structured field, and a fixed title groups one issue.
        Sentry.captureException(new Error('postGasStationOrder failed'), {
          extra: {
            fromChainId: others.chainServerId,
            toChainId: toChainId,
            toTokenAmount,
            fromTokenId: others.tokenId,
            fromTokenAmount: fromTokenAmount,
            fromUsdValue,
          },
        });
      }
    }
  };

  dexSwap = async (
    {
      chain,
      quote,
      needApprove,
      spender,
      pay_token_id,
      unlimited,
      gasPrice,
      shouldTwoStepApprove,
      postSwapParams,
      addHistoryData,
      swapPreferMEVGuarded,
    }: {
      chain: CHAINS_ENUM;
      quote: QuoteResult;
      needApprove: boolean;
      spender: string;
      pay_token_id: string;
      unlimited: boolean;
      gasPrice?: number;
      shouldTwoStepApprove: boolean;
      swapPreferMEVGuarded: boolean;

      postSwapParams?: Omit<
        Parameters<OpenApiService['postSwap']>[0],
        'tx_id' | 'tx'
      >;
      addHistoryData: Omit<SwapTxHistoryItem, 'hash'>;
    },
    $ctx?: any
  ) => {
    const account = await preferenceService.getCurrentAccount();
    if (!account) throw new Error(t('background.error.noCurrentAccount'));
    const chainObj = findChainByEnum(chain);
    if (!chainObj)
      throw new Error(t('background.error.notFindChain', { chain }));

    const shouldBatchTempoSwap =
      needApprove &&
      shouldUseTempoBatchTransaction({
        chainServerId: chainObj.serverId,
        accountType: account.type,
        txCount: 1 + Number(needApprove) + Number(shouldTwoStepApprove),
      });

    if (shouldBatchTempoSwap) {
      const txs = await this.buildDexSwapTxs(
        {
          chainObj,
          quote,
          needApprove,
          spender,
          pay_token_id,
          gasPrice,
          shouldTwoStepApprove,
          swapPreferMEVGuarded,
        },
        $ctx,
        account
      );

      if (!txs.length) return;
      const batchedTx = buildTempoBatchTransaction(txs as any, {
        stripTopLevelData: false,
      }) as Tx;

      if (postSwapParams) {
        swapService.addTx(chain, quote.tx.data, postSwapParams);
        transactionHistoryService.addCacheHistoryData(
          `${chain}-${getTxMatchData({ data: quote.tx.data })}`,
          addHistoryData,
          'swap'
        );
      }

      await this.sendRequest({
        $ctx: {
          ga: {
            ...$ctx?.ga,
            source: 'approvalAndSwap|swap',
          },
        },
        method: 'eth_sendTransaction',
        params: [batchedTx],
      });
      return;
    }

    try {
      if (shouldTwoStepApprove) {
        unTriggerTxCounter.increase(3);
        await this.approveToken(
          chainObj.serverId,
          pay_token_id,
          spender,
          0,
          {
            ga: {
              ...$ctx?.ga,
              source: 'approvalAndSwap|tokenApproval',
            },
          },
          gasPrice,
          { isSwap: true, swapPreferMEVGuarded }
        );
        unTriggerTxCounter.decrease();
      }

      if (needApprove) {
        if (!shouldTwoStepApprove) {
          unTriggerTxCounter.increase(2);
        }
        await this.approveToken(
          chainObj.serverId,
          pay_token_id,
          spender,
          // unlimited ? MAX_UNSIGNED_256_INT : quote.fromTokenAmount,
          quote.fromTokenAmount,
          {
            ga: {
              ...$ctx?.ga,
              source: 'approvalAndSwap|tokenApproval',
            },
          },
          gasPrice,
          { isSwap: true, swapPreferMEVGuarded }
        );
        unTriggerTxCounter.decrease();
      }

      if (postSwapParams) {
        swapService.addTx(chain, quote.tx.data, postSwapParams);
        transactionHistoryService.addCacheHistoryData(
          `${chain}-${getTxMatchData({ data: quote.tx.data })}`,
          addHistoryData,
          'swap'
        );
      }
      await this.sendRequest({
        $ctx:
          needApprove && pay_token_id !== chainObj.nativeTokenAddress
            ? {
                ga: {
                  ...$ctx?.ga,
                  source: 'approvalAndSwap|swap',
                },
              }
            : $ctx,
        method: 'eth_sendTransaction',
        params: [
          {
            from: quote.tx.from,
            to: quote.tx.to,
            data: quote.tx.data || '0x',
            value: `0x${new BigNumber(quote.tx.value || '0').toString(16)}`,
            chainId: chainObj.id,
            gasPrice: gasPrice
              ? `0x${new BigNumber(gasPrice).toString(16)}`
              : undefined,
            isSwap: true,
            swapPreferMEVGuarded,
          },
        ],
      });
      unTriggerTxCounter.decrease();
    } catch (e) {
      unTriggerTxCounter.reset();
    }
  };

  private buildDexSwapTxs = async (
    {
      chainObj,
      quote,
      needApprove,
      spender,
      pay_token_id,
      gasPrice,
      shouldTwoStepApprove,
      swapPreferMEVGuarded,
    }: {
      chainObj: NonNullable<ReturnType<typeof findChainByEnum>>;
      quote: QuoteResult;
      needApprove: boolean;
      spender: string;
      pay_token_id: string;
      gasPrice?: number;
      shouldTwoStepApprove: boolean;
      swapPreferMEVGuarded: boolean;
    },
    $ctx?: any,
    account?: Account
  ) => {
    const txs: Tx[] = [];

    try {
      if (shouldTwoStepApprove) {
        unTriggerTxCounter.increase(3);
        const res = await this.approveToken(
          chainObj.serverId,
          pay_token_id,
          spender,
          0,
          {
            ga: {
              ...$ctx?.ga,
              source: 'approvalAndSwap|tokenApproval',
            },
          },
          gasPrice,
          { isSwap: true, swapPreferMEVGuarded },
          true,
          account
        );
        txs.push(res.params[0]);
        unTriggerTxCounter.decrease();
      }

      if (needApprove) {
        if (!shouldTwoStepApprove) {
          unTriggerTxCounter.increase(2);
        }
        const res = await this.approveToken(
          chainObj.serverId,
          pay_token_id,
          spender,
          quote.fromTokenAmount,
          {
            ga: {
              ...$ctx?.ga,
              source: 'approvalAndSwap|tokenApproval',
            },
          },
          gasPrice,
          { isSwap: true, swapPreferMEVGuarded },
          true,
          account
        );

        txs.push(res.params[0]);
        unTriggerTxCounter.decrease();
      }

      const res = await this.sendRequest(
        {
          $ctx:
            needApprove && pay_token_id !== chainObj.nativeTokenAddress
              ? {
                  ga: {
                    ...$ctx?.ga,
                    source: 'approvalAndSwap|swap',
                  },
                }
              : $ctx,
          method: 'eth_sendTransaction',
          params: [
            {
              from: quote.tx.from,
              to: quote.tx.to,
              data: quote.tx.data || '0x',
              value: `0x${new BigNumber(quote.tx.value || '0').toString(16)}`,
              chainId: chainObj.id,
              gasPrice: gasPrice
                ? `0x${new BigNumber(gasPrice).toString(16)}`
                : undefined,
              isSwap: true,
              swapPreferMEVGuarded,
            },
          ],
        },
        {
          isBuild: true,
          account,
        }
      );
      txs.push(res.params[0]);
      unTriggerTxCounter.decrease();
    } catch (e) {
      unTriggerTxCounter.reset();
    }

    return txs;
  };

  buildDexSwap = async (
    {
      chain,
      quote,
      needApprove,
      spender,
      pay_token_id,
      unlimited,
      gasPrice,
      shouldTwoStepApprove,
      postSwapParams,
      addHistoryData,
      swapPreferMEVGuarded,
    }: {
      chain: CHAINS_ENUM;
      quote: QuoteResult;
      needApprove: boolean;
      spender: string;
      pay_token_id: string;
      unlimited: boolean;
      gasPrice?: number;
      shouldTwoStepApprove: boolean;
      swapPreferMEVGuarded: boolean;

      postSwapParams?: Omit<
        Parameters<OpenApiService['postSwap']>[0],
        'tx_id' | 'tx'
      >;
      addHistoryData: Omit<SwapTxHistoryItem, 'hash'>;
    },
    $ctx?: any
  ) => {
    const account = await preferenceService.getCurrentAccount();
    if (!account) throw new Error(t('background.error.noCurrentAccount'));
    const chainObj = findChainByEnum(chain);
    if (!chainObj)
      throw new Error(t('background.error.notFindChain', { chain }));

    const txs = await this.buildDexSwapTxs(
      {
        chainObj,
        quote,
        needApprove,
        spender,
        pay_token_id,
        gasPrice,
        shouldTwoStepApprove,
        swapPreferMEVGuarded,
      },
      $ctx,
      account
    );

    if (postSwapParams) {
      swapService.addTx(chain, quote.tx.data, postSwapParams);
      transactionHistoryService.addCacheHistoryData(
        `${chain}-${getTxMatchData({ data: quote.tx.data })}`,
        addHistoryData,
        'swap'
      );
    }

    if (
      shouldUseTempoBatchTransaction({
        chainServerId: chainObj.serverId,
        accountType: account.type,
        txs,
      })
    ) {
      return [
        buildTempoBatchTransaction(txs as any, {
          stripTopLevelData: false,
        }) as Tx,
      ];
    }

    return txs;
  };

  bridgeToken = async (
    {
      approveId,
      to,
      data,
      payTokenRawAmount,
      payTokenId,
      payTokenChainServerId,
      shouldApprove,
      shouldTwoStepApprove,
      gasPrice,
      info,
      value,
      addHistoryData,
    }: {
      approveId?: string;
      data: string;
      to: string;
      value: string;
      chainId: number;
      shouldApprove: boolean;
      shouldTwoStepApprove: boolean;
      payTokenId: string;
      payTokenChainServerId: string;
      payTokenRawAmount: string;
      gasPrice?: number;
      info: BridgeRecord;
      addHistoryData: Omit<BridgeTxHistoryItem, 'hash'>;
    },
    $ctx?: any
  ) => {
    const account = await preferenceService.getCurrentAccount();
    if (!account) throw new Error(t('background.error.noCurrentAccount'));
    const chainObj = findChain({ serverId: payTokenChainServerId });
    if (!chainObj)
      throw new Error(
        t('background.error.notFindChain', { payTokenChainServerId })
      );

    const shouldBatchTempoBridge =
      shouldApprove &&
      shouldUseTempoBatchTransaction({
        chainServerId: chainObj.serverId,
        accountType: account.type,
        txCount: 1 + Number(shouldApprove) + Number(shouldTwoStepApprove),
      });

    if (shouldBatchTempoBridge) {
      const txs = await this.buildBridgeTokenTxs(
        {
          approveId,
          to,
          data,
          payTokenRawAmount,
          payTokenId,
          chainObj,
          shouldApprove,
          shouldTwoStepApprove,
          gasPrice,
          value,
        },
        $ctx,
        account
      );

      if (!txs.length) return;
      const batchedTx = buildTempoBatchTransaction(txs as any, {
        stripTopLevelData: false,
      }) as Tx;

      if (info) {
        bridgeService.addTx(chainObj.enum, data, info);
        transactionHistoryService.addCacheHistoryData(
          `${chainObj.enum}-${getTxMatchData({ data })}`,
          addHistoryData,
          'bridge'
        );
      }

      await this.sendRequest({
        $ctx: {
          ga: {
            ...$ctx?.ga,
            source: 'approvalAndBridge|bridge',
          },
        },
        method: 'eth_sendTransaction',
        params: [batchedTx],
      });
      return;
    }

    try {
      if (shouldTwoStepApprove) {
        unTriggerTxCounter.increase(3);
        await this.approveToken(
          payTokenChainServerId,
          payTokenId,
          approveId || to,
          0,
          {
            ga: {
              ...$ctx?.ga,
              source: 'approvalAndBridge|tokenApproval',
            },
          },
          gasPrice,
          { isBridge: true }
        );
        unTriggerTxCounter.decrease();
      }

      if (shouldApprove) {
        if (!shouldTwoStepApprove) {
          unTriggerTxCounter.increase(2);
        }
        await this.approveToken(
          payTokenChainServerId,
          payTokenId,
          approveId || to,
          payTokenRawAmount,
          {
            ga: {
              ...$ctx?.ga,
              source: 'approvalAndBridge|tokenApproval',
            },
          },
          gasPrice,
          { isBridge: true }
        );
        unTriggerTxCounter.decrease();
      }

      if (info) {
        bridgeService.addTx(chainObj.enum, data, info);
        transactionHistoryService.addCacheHistoryData(
          `${chainObj.enum}-${getTxMatchData({ data })}`,
          addHistoryData,
          'bridge'
        );
      }
      await this.sendRequest({
        $ctx:
          shouldApprove && payTokenId !== chainObj.nativeTokenAddress
            ? {
                ga: {
                  ...$ctx?.ga,
                  source: 'approvalAndBridge|bridge',
                },
              }
            : $ctx,
        method: 'eth_sendTransaction',
        params: [
          {
            from: account.address,
            to: to,
            data: data || '0x',
            value: `0x${new BigNumber(value || '0').toString(16)}`,
            chainId: chainObj.id,
            gasPrice: gasPrice
              ? `0x${new BigNumber(gasPrice).toString(16)}`
              : undefined,
            isBridge: true,
          },
        ],
      });
      unTriggerTxCounter.decrease();
    } catch (e) {
      unTriggerTxCounter.reset();
    }
  };

  private buildBridgeTokenTxs = async (
    {
      approveId,
      to,
      data,
      payTokenRawAmount,
      payTokenId,
      chainObj,
      shouldApprove,
      shouldTwoStepApprove,
      gasPrice,
      value,
    }: {
      approveId?: string;
      data: string;
      to: string;
      value: string;
      shouldApprove: boolean;
      shouldTwoStepApprove: boolean;
      payTokenId: string;
      chainObj: NonNullable<ReturnType<typeof findChain>>;
      payTokenRawAmount: string;
      gasPrice?: number;
    },
    $ctx?: any,
    account?: Account
  ) => {
    const txs: Tx[] = [];
    try {
      if (shouldTwoStepApprove) {
        unTriggerTxCounter.increase(3);
        const res = await this.approveToken(
          chainObj.serverId,
          payTokenId,
          approveId || to,
          0,
          {
            ga: {
              ...$ctx?.ga,
              source: 'approvalAndBridge|tokenApproval',
            },
          },
          gasPrice,
          { isBridge: true },
          true,
          account
        );
        txs.push(res.params[0]);
        unTriggerTxCounter.decrease();
      }

      if (shouldApprove) {
        if (!shouldTwoStepApprove) {
          unTriggerTxCounter.increase(2);
        }
        const res = await this.approveToken(
          chainObj.serverId,
          payTokenId,
          approveId || to,
          payTokenRawAmount,
          {
            ga: {
              ...$ctx?.ga,
              source: 'approvalAndBridge|tokenApproval',
            },
          },
          gasPrice,
          { isBridge: true },
          true,
          account
        );
        txs.push(res.params[0]);
        unTriggerTxCounter.decrease();
      }

      const res = await this.sendRequest(
        {
          $ctx:
            shouldApprove && payTokenId !== chainObj.nativeTokenAddress
              ? {
                  ga: {
                    ...$ctx?.ga,
                    source: 'approvalAndBridge|bridge',
                  },
                }
              : $ctx,
          method: 'eth_sendTransaction',
          params: [
            {
              from: account?.address,
              to: to,
              data: data || '0x',
              value: `0x${new BigNumber(value || '0').toString(16)}`,
              chainId: chainObj.id,
              gasPrice: gasPrice
                ? `0x${new BigNumber(gasPrice).toString(16)}`
                : undefined,
              isBridge: true,
            },
          ],
        },
        {
          isBuild: true,
          account,
        }
      );
      txs.push(res.params[0]);
      unTriggerTxCounter.decrease();
    } catch (e) {
      unTriggerTxCounter.reset();
    }

    return txs;
  };

  buildBridgeToken = async (
    {
      approveId,
      to,
      data,
      payTokenRawAmount,
      payTokenId,
      payTokenChainServerId,
      shouldApprove,
      shouldTwoStepApprove,
      gasPrice,
      info,
      value,
      addHistoryData,
    }: {
      approveId?: string;
      data: string;
      to: string;
      value: string;
      chainId: number;
      shouldApprove: boolean;
      shouldTwoStepApprove: boolean;
      payTokenId: string;
      payTokenChainServerId: string;
      payTokenRawAmount: string;
      gasPrice?: number;
      info: BridgeRecord;
      addHistoryData: Omit<BridgeTxHistoryItem, 'hash'>;
    },
    $ctx?: any
  ) => {
    const account = await preferenceService.getCurrentAccount();
    if (!account) throw new Error(t('background.error.noCurrentAccount'));
    const chainObj = findChain({ serverId: payTokenChainServerId });
    if (!chainObj)
      throw new Error(
        t('background.error.notFindChain', { payTokenChainServerId })
      );

    const txs = await this.buildBridgeTokenTxs(
      {
        approveId,
        to,
        data,
        payTokenRawAmount,
        payTokenId,
        chainObj,
        shouldApprove,
        shouldTwoStepApprove,
        gasPrice,
        value,
      },
      $ctx,
      account
    );

    if (info) {
      bridgeService.addTx(chainObj.enum, data, info);
      transactionHistoryService.addCacheHistoryData(
        `${chainObj.enum}-${getTxMatchData({ data })}`,
        addHistoryData,
        'bridge'
      );
    }

    if (
      shouldApprove &&
      shouldUseTempoBatchTransaction({
        chainServerId: chainObj.serverId,
        accountType: account.type,
        txs,
      })
    ) {
      return [
        buildTempoBatchTransaction(txs as any, {
          stripTopLevelData: false,
        }) as Tx,
      ];
    }

    return txs;
  };

  getUnTriggerTxCount = () => {
    return unTriggerTxCounter.count;
  };

  generateApproveTokenTx = ({
    from,
    to,
    chainId,
    spender,
    amount,
  }: {
    from: string;
    to: string;
    chainId: number;
    spender: string;
    amount: string;
  }) => {
    return {
      from,
      to,
      chainId: chainId,
      value: '0x',
      data: ((abiCoder as unknown) as AbiCoder).encodeFunctionCall(
        {
          constant: false,
          inputs: [
            {
              name: '_spender',
              type: 'address',
            },
            {
              name: '_value',
              type: 'uint256',
            },
          ],
          name: 'approve',
          outputs: [
            {
              name: '',
              type: 'bool',
            },
          ],
          payable: false,
          stateMutability: 'nonpayable',
          type: 'function',
        },
        [toChecksumAddress(spender), amount] as any
      ),
    };
  };

  approveToken = async (
    chainServerId: string,
    id: string,
    spender: string,
    amount: number | string,
    $ctx?: any,
    gasPrice?: number,
    extra?: {
      isSwap?: boolean;
      swapPreferMEVGuarded?: boolean;
      isBridge?: boolean;
    },
    isBuild = false,
    currentAccount?: Account
  ) => {
    const account =
      currentAccount || (await preferenceService.getCurrentAccount());
    if (!account) throw new Error(t('background.error.noCurrentAccount'));
    const chainId = findChain({
      serverId: chainServerId,
    })?.id;
    if (!chainId) throw new Error(t('background.error.invalidChainId'));
    let tx: any = {
      from: account.address,
      to: id,
      chainId: chainId,
      data: ((abiCoder as unknown) as AbiCoder).encodeFunctionCall(
        {
          constant: false,
          inputs: [
            {
              name: '_spender',
              type: 'address',
            },
            {
              name: '_value',
              type: 'uint256',
            },
          ],
          name: 'approve',
          outputs: [
            {
              name: '',
              type: 'bool',
            },
          ],
          payable: false,
          stateMutability: 'nonpayable',
          type: 'function',
        },
        [toChecksumAddress(spender), amount] as any
      ),
    };
    if (gasPrice) {
      tx.gasPrice = gasPrice;
    }
    if (extra) {
      tx = {
        ...tx,
        ...extra,
      };
    }
    return await this.sendRequest(
      {
        $ctx,
        method: 'eth_sendTransaction',
        params: [tx],
      },
      {
        isBuild,
      }
    );
  };

  lockdownPermit2 = async (
    input: {
      id: string;
      chainServerId: string;
      tokenSpenders: TokenSpenderPair[];
      $ctx?: any;
      gasPrice?: number;
    },
    isBuild = false
  ) => {
    const {
      chainServerId,
      id,
      tokenSpenders: _tokenSpenders,
      $ctx,
      gasPrice,
    } = input;

    const tokenSpenders = JSON.parse(JSON.stringify(_tokenSpenders));
    tokenSpenders.forEach((item: TokenSpenderPair) => {
      item.token = toChecksumAddress(item.token);
      item.spender = toChecksumAddress(item.spender);
    });

    const account = await preferenceService.getCurrentAccount();
    if (!account) throw new Error(t('background.error.noCurrentAccount'));
    const chainId = findChain({
      serverId: chainServerId,
    })?.id;
    if (!chainId) throw new Error(t('background.error.invalidChainId'));
    const tx: any = {
      from: account.address,
      to: id,
      chainId: chainId,
      data: web3AbiCoder.encodeFunctionCall(
        {
          constant: false,
          inputs: [
            {
              name: 'approvals',
              type: 'tuple[]',
              internalType: 'tuple[]',
              components: [
                { type: 'address', name: 'token' },
                { type: 'address', name: 'spender' },
              ],
            },
          ],
          name: 'lockdown',
          outputs: [
            {
              name: '',
              type: 'bool',
            },
          ],
          payable: false,
          stateMutability: 'nonpayable',
          type: 'function',
        },
        [tokenSpenders] as any
      ),
    };
    if (gasPrice) {
      tx.gasPrice = gasPrice;
    }

    return await this.sendRequest(
      {
        $ctx,
        method: 'eth_sendTransaction',
        params: [tx],
      },
      {
        isBuild,
      }
    );
  };

  fetchEstimatedL1Fee = async (
    txMeta: Record<string, any> & {
      txParams: any;
    },
    chain: CHAINS_ENUM = CHAINS_ENUM.OP,
    _account?: Account
  ) => {
    const account = _account || (await preferenceService.getCurrentAccount());
    if (!account) throw new Error(t('background.error.noCurrentAccount'));
    buildinProvider.currentProvider.currentAccount = account.address;
    buildinProvider.currentProvider.currentAccountType = account.type;
    buildinProvider.currentProvider.currentAccountBrand = account.brandName;
    buildinProvider.currentProvider.chainId = findChain({
      enum: chain,
    })!.network;

    const provider = new ethers.providers.Web3Provider(
      buildinProvider.currentProvider
    );

    const res = await estimateL1Fee({
      txParams: txMeta.txParams,
      chain,
      provider,
    });

    return res;
  };

  mintDBKChainNFT = async () => {
    const account = await preferenceService.getCurrentAccount();
    if (!account) throw new Error(t('background.error.noCurrentAccount'));
    await this.sendRequest({
      method: 'eth_sendTransaction',
      params: [
        {
          from: account.address,
          to: DBK_NFT_CONTRACT_ADDRESS,
          chainId: DBK_CHAIN_ID,
          data: ((abiCoder as unknown) as AbiCoder).encodeFunctionCall(
            {
              name: 'mint',
              inputs: [],
              outputs: [],
              stateMutability: 'nonpayable',
              type: 'function',
            },
            []
          ),
        },
      ],
    });
  };

  transferNFT = async (
    {
      to,
      chainServerId,
      contractId,
      abi,
      tokenId,
      amount,
    }: {
      to: string;
      chainServerId: string;
      contractId: string;
      abi: 'ERC721' | 'ERC1155';
      tokenId: string;
      amount?: number;
    },
    $ctx?: any
  ) => {
    const account = await preferenceService.getCurrentAccount();
    if (!account) throw new Error(t('background.error.noCurrentAccount'));
    const chainId = findChain({
      serverId: chainServerId,
    })?.id;
    if (!chainId) throw new Error(t('background.error.invalidChainId'));
    if (abi === 'ERC721') {
      await this.sendRequest({
        $ctx,
        method: 'eth_sendTransaction',
        params: [
          {
            from: account.address,
            to: contractId,
            chainId: chainId,
            data: ((abiCoder as unknown) as AbiCoder).encodeFunctionCall(
              {
                constant: false,
                inputs: [
                  { internalType: 'address', name: 'from', type: 'address' },
                  { internalType: 'address', name: 'to', type: 'address' },
                  {
                    internalType: 'uint256',
                    name: 'tokenId',
                    type: 'uint256',
                  },
                ],
                name: 'safeTransferFrom',
                outputs: [],
                payable: false,
                stateMutability: 'nonpayable',
                type: 'function',
              },
              [
                toChecksumAddress(account.address),
                toChecksumAddress(to),
                tokenId,
              ]
            ),
          },
        ],
      });
    } else if (abi === 'ERC1155') {
      await this.sendRequest({
        $ctx,
        method: 'eth_sendTransaction',
        params: [
          {
            from: account.address,
            to: contractId,
            chainId: chainId,
            data: ((abiCoder as unknown) as AbiCoder).encodeFunctionCall(
              {
                inputs: [
                  {
                    internalType: 'address',
                    name: 'from',
                    type: 'address',
                  },
                  {
                    internalType: 'address',
                    name: 'to',
                    type: 'address',
                  },
                  {
                    internalType: 'uint256',
                    name: 'id',
                    type: 'uint256',
                  },
                  {
                    internalType: 'uint256',
                    name: 'amount',
                    type: 'uint256',
                  },
                  {
                    internalType: 'bytes',
                    name: 'data',
                    type: 'bytes',
                  },
                ],
                name: 'safeTransferFrom',
                outputs: [],
                stateMutability: 'nonpayable',
                type: 'function',
              },
              [
                toChecksumAddress(account.address),
                toChecksumAddress(to),
                tokenId,
                amount,
                [],
              ] as any
            ),
          },
        ],
      });
    } else {
      throw new Error(t('background.error.unknownAbi'));
    }
  };

  revokeNFTApprove = async (
    {
      chainServerId,
      contractId,
      spender,
      abi,
      nftTokenId,
      isApprovedForAll,
    }: {
      chainServerId: string;
      contractId: string;
      spender: string;
      abi: 'ERC721' | 'ERC1155' | '';
      isApprovedForAll: boolean;
      nftTokenId?: string | null | undefined;
    },
    $ctx?: any,
    isBuild = false
  ) => {
    const account = await preferenceService.getCurrentAccount();
    if (!account) throw new Error(t('background.error.noCurrentAccount'));
    const chainId = findChain({
      serverId: chainServerId,
    })?.id;
    if (!chainId) throw new Error(t('background.error.invalidChainId'));
    if (abi === 'ERC721') {
      if (isApprovedForAll) {
        return await this.sendRequest(
          {
            $ctx,
            method: 'eth_sendTransaction',
            params: [
              {
                from: account.address,
                to: contractId,
                chainId: chainId,
                data: ((abiCoder as unknown) as AbiCoder).encodeFunctionCall(
                  {
                    inputs: [
                      {
                        internalType: 'address',
                        name: 'operator',
                        type: 'address',
                      },
                      {
                        internalType: 'bool',
                        name: 'approved',
                        type: 'bool',
                      },
                    ],
                    name: 'setApprovalForAll',
                    outputs: [],
                    stateMutability: 'nonpayable',
                    type: 'function',
                  },
                  [toChecksumAddress(spender), false] as any
                ),
              },
            ],
          },
          {
            isBuild,
          }
        );
      } else {
        return await this.sendRequest(
          {
            $ctx,
            method: 'eth_sendTransaction',
            params: [
              {
                from: account.address,
                to: contractId,
                chainId: chainId,
                data: ((abiCoder as unknown) as AbiCoder).encodeFunctionCall(
                  {
                    constant: false,
                    inputs: [
                      { internalType: 'address', name: 'to', type: 'address' },
                      {
                        internalType: 'uint256',
                        name: 'tokenId',
                        type: 'uint256',
                      },
                    ],
                    name: 'approve',
                    outputs: [],
                    payable: false,
                    stateMutability: 'nonpayable',
                    type: 'function',
                  },
                  [
                    '0x0000000000000000000000000000000000000000',
                    nftTokenId,
                  ] as any
                ),
              },
            ],
          },
          {
            isBuild,
          }
        );
      }
    } else if (abi === 'ERC1155') {
      return await this.sendRequest(
        {
          $ctx,
          method: 'eth_sendTransaction',
          params: [
            {
              from: account.address,
              to: contractId,
              data: ((abiCoder as unknown) as AbiCoder).encodeFunctionCall(
                {
                  constant: false,
                  inputs: [
                    { internalType: 'address', name: 'to', type: 'address' },
                    { internalType: 'bool', name: 'approved', type: 'bool' },
                  ],
                  name: 'setApprovalForAll',
                  outputs: [],
                  payable: false,
                  stateMutability: 'nonpayable',
                  type: 'function',
                },
                [toChecksumAddress(spender), false] as any
              ),
              chainId,
            },
          ],
        },
        {
          isBuild,
        }
      );
    } else {
      throw new Error(t('background.error.unknownAbi'));
    }
  };

  initAlianNames = async () => {
    await preferenceService.changeInitAlianNameStatus();
    const contacts = await this.listContact();
    const keyrings = await keyringService.getAllTypedAccounts();
    const walletConnectKeyrings = keyrings.filter(
      (item) => item.type === 'WalletConnect'
    );
    const catergoryGroupAccount = keyrings.map((item) => ({
      type: item.type,
      accounts: item.accounts,
    }));
    let walletConnectList: DisplayedKeryring['accounts'] = [];
    for (let i = 0; i < walletConnectKeyrings.length; i++) {
      const keyring = walletConnectKeyrings[i];
      walletConnectList = [...walletConnectList, ...keyring.accounts];
    }
    const groupedWalletConnectList = groupBy(walletConnectList, 'brandName');
    if (keyrings.length > 0) {
      Object.keys(groupedWalletConnectList).forEach((key) => {
        groupedWalletConnectList[key].map((acc, index) => {
          if (
            contacts.find((contact) =>
              isSameAddress(contact.address, acc.address)
            )
          ) {
            return;
          }
          this.updateAlianName(
            acc?.address,
            `${WALLET_BRAND_CONTENT[acc?.brandName]} ${index + 1}`
          );
        });
      });
      const catergories = groupBy(
        catergoryGroupAccount.filter((group) => group.type !== 'WalletConnect'),
        'type'
      );
      const result = Object.keys(catergories)
        .map((key) =>
          catergories[key].map((item) =>
            item.accounts.map((acc) => ({
              address: acc.address,
              type: key,
            }))
          )
        )
        .map((item) => item.flat(1));
      result.forEach((group) =>
        group.forEach((acc, index) => {
          this.updateAlianName(
            acc?.address,
            `${BRAND_ALIAN_TYPE_TEXT[acc?.type]} ${index + 1}`
          );
        })
      );
    }
    if (contacts.length !== 0 && keyrings.length !== 0) {
      const allAccounts = keyrings.map((item) => item.accounts).flat();
      const sameAddressList = contacts.filter((item) =>
        allAccounts.find((contact) =>
          isSameAddress(contact.address, item.address)
        )
      );
      if (sameAddressList.length > 0) {
        sameAddressList.forEach((item) =>
          this.updateAlianName(item.address, item.name)
        );
      }
    }
  };

  getPendingApprovalCount = () => {
    return notificationService.approvals.length;
  };

  activeFirstApproval = () => {
    notificationService.activeFirstApproval();
  };

  unlock = async (password: string) => {
    const alianNameInited = await preferenceService.getInitAlianNameStatus();
    const alianNames = contactBookService.listAlias();
    await keyringService.submitPassword(password);
    sessionService.broadcastEvent('unlock');
    if (!alianNameInited && alianNames.length === 0) {
      this.initAlianNames();
    }
    const hasOtherProvider = preferenceService.getHasOtherProvider();
    const isDefaultWallet = preferenceService.getIsDefaultWallet();
    if (!hasOtherProvider) {
      setPopupIcon('default');
    } else {
      setPopupIcon(isDefaultWallet ? 'rabby' : 'metamask');
    }

    uninstalledService.syncStatus();

    setTimeout(() => {
      eventBus.emit(EVENTS.broadcastToUI, {
        method: EVENTS.UNLOCK_WALLET,
      });
    });
  };
  isUnlocked = () => keyringService.isUnlocked();
  getWalletStatus = () => ({
    isBooted: this.isBooted(),
    isUnlocked: this.isUnlocked(),
  });

  lockWallet = async () => {
    oneKeyLockGeneration++;
    if (notificationService.approvals.length) {
      notificationService.rejectAllApprovals();
    }
    // A first-time import can be waiting for a PIN before it reaches the vault.
    const imports = Object.entries(stashKeyrings).filter(
      ([, keyring]) => keyring.type === KEYRING_CLASS.HARDWARE.ONEKEY
    );
    for (const [id] of imports) delete stashKeyrings[id];
    await keyringService.setLocked(imports.map(([, keyring]) => keyring));
    // The keyring is locked from here on, so tell the UI before the remaining
    // best-effort cleanup. A throw below must not leave open pages rendering
    // protected content against a stale "unlocked" snapshot.
    eventBus.emit(EVENTS.broadcastToUI, {
      method: EVENTS.LOCK_WALLET,
    });
    cancelAllSignTxPreparations();
    if (isManifestV3) {
      await Browser.storage.session.clear();
    }
    sessionService.broadcastEvent('accountsChanged', []);
    sessionService.broadcastEvent('lock');
    setPopupIcon('locked');
  };

  setAutoLockTime = (time: number) => {
    return autoLockService.setAutoLockTime(time);
  };

  setLastActiveTime = () => {
    return autoLockService.setLastActiveTime();
  };

  setHiddenBalance = (isHidden: boolean) => {
    return preferenceService.setHiddenBalance(isHidden);
  };

  getIsShowTestnet = () => {
    return preferenceService.getIsShowTestnet();
  };

  setIsShowTestnet = (value: boolean) => {
    return preferenceService.setIsShowTestnet(value);
  };

  getIsLedgerClearSigningEnabled = () => {
    return preferenceService.getIsLedgerClearSigningEnabled();
  };

  setIsLedgerClearSigningEnabled = (value: boolean) => {
    return preferenceService.setIsLedgerClearSigningEnabled(value);
  };

  getUserDataTrackingOptOut = () => {
    return preferenceService.getUserDataTrackingOptOut();
  };

  setUserDataTrackingOptOut = (value: boolean) => {
    return preferenceService.setUserDataTrackingOptOut(value);
  };

  setDesktopTokensAllMode = (value: boolean) => {
    return preferenceService.setDesktopTokensAllMode(value);
  };

  setPopupOpen = (isOpen) => {
    preferenceService.setPopupOpen(isOpen);
  };
  openIndexPage = openIndexPage;

  openGasAccountPopup = async (options?: { clearApprovals?: boolean }) => {
    const { clearApprovals = true } = options || {};
    if (clearApprovals) {
      this.rejectAllApprovals();
    }

    await this.setPageStateCache({
      path: '/gas-account',
      params: {},
      states: {},
    });

    if (
      isManifestV3 &&
      Browser?.action?.openPopup &&
      typeof Browser?.action?.openPopup === 'function'
    ) {
      try {
        await Browser?.action?.openPopup();
        return true;
      } catch (error) {
        console.error('[openGasAccountPopup] openPopup failed', error);
      }
    }

    await openIndexPage('/gas-account');
    return false;
  };

  openInDesktop = async (
    _url: string,
    options?: {
      triggerFocusEventOnDesktop?: boolean;
    }
  ) => {
    const { triggerFocusEventOnDesktop = true } = options || {};

    const path = _url.replace(/^\//, '');
    const pageType = getDesktopPageType(path);
    const desktopTabIds =
      preferenceService.getPreference('desktopTabIds') || {};
    const storedTabId = desktopTabIds[pageType];

    const currentDesktopTab = storedTabId
      ? await Browser.tabs.get(storedTabId).catch(() => null)
      : null;

    const url = `desktop.html#/${path}`;
    if (currentDesktopTab) {
      const tab = await Browser.tabs.update(currentDesktopTab.id, {
        active: true,
        url: url,
      });
      triggerFocusEventOnDesktop &&
        eventBus.emit(EVENTS.broadcastToUI, {
          method: EVENTS.DESKTOP.FOCUSED,
        });
      const currentWindow = await Browser.windows.getLastFocused();
      if (tab.windowId && tab.windowId !== currentWindow.id) {
        Browser.windows.update(tab.windowId, {
          focused: true,
        });
      }
      return tab;
    }
    const tab = await Browser.tabs.create({
      active: true,
      url: url,
    });
    const latestIds = preferenceService.getPreference('desktopTabIds') || {};
    preferenceService.setPreferencePartials({
      desktopTabIds: { ...latestIds, [pageType]: tab.id },
    });
    return tab;
  };

  openBiometricUnlockSetupWindow = async (params?: { from?: string }) => {
    if (params?.from !== 'settings') {
      await this.clearPageStateCache();
    }
    const {
      top: cTop,
      left: cLeft,
      width,
    } = await Browser.windows.getLastFocused({
      windowTypes: ['normal'],
    } as Windows.GetInfo);
    const from = params?.from ? `?from=${encodeURIComponent(params.from)}` : '';
    const url = `index.html#/biometric-unlock-setup${from}`;
    const top = cTop;
    const left = cLeft! + width! - 500;
    return Browser.windows.create({
      focused: true,
      url,
      type: 'popup',
      width: 400,
      height: 460,
      left,
      top,
    });
  };

  openActionPopup = async () => {
    if (
      isManifestV3 &&
      Browser?.action?.openPopup &&
      typeof Browser?.action?.openPopup === 'function'
    ) {
      try {
        await Browser?.action?.openPopup();
        return true;
      } catch (error) {
        console.error('[openActionPopup] openPopup failed', error);
      }
    }
    return false;
  };

  finishBiometricUnlockSetup = async (
    setupWindowId?: number,
    options?: { openSettings?: boolean }
  ) => {
    const shouldOpenSettings = options?.openSettings ?? true;
    if (shouldOpenSettings) {
      await this.setPageStateCache({
        path: '/dashboard',
        params: {},
        states: {
          action: 'open-settings',
        },
      });
    } else {
      await this.clearPageStateCache();
    }

    if (typeof setupWindowId === 'number') {
      try {
        await Browser.windows.remove(setupWindowId);
      } catch (error) {
        console.error(
          '[finishBiometricUnlockSetup] close setup window failed',
          error
        );
      }
    }

    setTimeout(() => {
      this.openActionPopup();
    }, 300);
  };

  hasPageStateCache = () => pageStateCacheService.has();
  getPageStateCache = () => {
    if (!this.isUnlocked()) return null;
    return pageStateCacheService.get();
  };
  clearPageStateCache = () => pageStateCacheService.clear();
  setPageStateCache = (cache: CacheState) => pageStateCacheService.set(cache);
  getTransactionsCache = (address: string) =>
    transactionsService.getTransactions(address);
  updateTransactionsCache = (address: string, data: TxHistoryResult) =>
    transactionsService.updateTransactions(address, data);

  getIndexByAddress = (address: string, type: string) => {
    const hasIndex = KEYRING_WITH_INDEX.includes(type as any);
    if (!hasIndex) return null;
    const keyring = keyringService.getKeyringByType(type);
    if (!keyring) return null;
    switch (type) {
      case KEYRING_CLASS.HARDWARE.LEDGER: {
        return keyring.getIndexFromAddress(address);
      }
      case KEYRING_CLASS.HARDWARE.GRIDPLUS: {
        const accountIndices = keyring.accountIndices;
        const accounts = keyring.accounts;
        const index = accounts.findIndex(
          (account) => account.toLowerCase() === address.toLowerCase()
        );
        if (index === -1) return null;
        if (accountIndices.length - 1 < index) return null;
        return accountIndices[index];
      }
      default:
        return null;
    }
  };

  // 写入本地余额缓存；仅完整刷新时更新时间戳，确保部分失败时下次会重试
  private persistBalanceCache = async (
    address: string,
    balance: BalanceCacheData,
    updateSyncTimestamp: boolean
  ) => {
    preferenceService.updateBalanceAboutCache(address, {
      totalBalance: balance,
    });

    try {
      await Promise.all([
        balanceDbService.putBalance(address, balance),
        updateSyncTimestamp &&
          syncDbService.setUpdatedAt({
            address,
            scene: BALANCE_SYNC_SCENE,
            updatedAt: Date.now(),
          }),
      ]);
    } catch (error) {
      // Dexie 写入失败时不影响返回余额
    }
  };

  private getTotalBalanceCached = cached(
    'getTotalBalanceCached',
    async (address: string) => {
      const addresses = await keyringService.getAllAdresses();
      const filtered = addresses.filter((item) =>
        isSameAddress(item.address, address)
      );
      let core = false;
      if (
        filtered.some((item) => CORE_KEYRING_TYPES.includes(item.type as any))
      ) {
        core = true;
      }
      const [evmResult, appChainResult] = await Promise.allSettled([
        openapiService.getTotalBalance(address, core),
        openapiService.getAppChainList(address),
      ]);
      const evm = extractValidEvmBalance(evmResult);
      const appChain = extractValidAppChainBalance(appChainResult);

      // 仅单边失败时需要读旧缓存兜底
      const previous =
        !!evm !== !!appChain
          ? await this.getAddressCacheBalance(address)
          : null;
      const evmError =
        evmResult.status === 'rejected' ? evmResult.reason : undefined;
      const { data: formatData, isComplete } = mergeBalanceWithFallback({
        evm,
        appChain,
        previous,
        evmError,
      });

      await this.persistBalanceCache(address, formatData, isComplete);

      if (!isComplete) {
        // EVM 缺链错误继续抛出以保留缺链提示，AppChain 已写入本地缓存
        if (!evm && isMissingChainError(evmError)) {
          throw evmError;
        }
        // 部分失败时不直接 return，避免 cached() 续期 TTL
        throw new PartialBalanceError(formatData);
      }

      return formatData;
    },
    {
      timeout: BALANCE_LOADING_CONFS.TIMEOUT,
      maxSize: BALANCE_LOADING_CONFS.CACHE_LIMIT,
    }
  );

  /**
   * @description get balance about info by address,
   * it will use cache in memory, or re-fetch, update-cache
   * AND **persist the cache to preference store** if expired
   */
  getInMemoryAddressBalance = async (address: string, force = false) => {
    const addr = address?.toLowerCase() || '';
    try {
      return await this.getTotalBalanceCached.fn([addr], addr, force);
    } catch (error) {
      if (error instanceof PartialBalanceError) {
        // 清理未过期的旧内存缓存，避免后续普通读取跳回旧值
        this.getTotalBalanceCached.forceExpire(addr);
        return error.fallbackBalance;
      }
      if (isMissingChainError(error)) {
        // AppChain 可能已落盘更新，清理旧内存缓存避免后续读取跳回旧值
        this.getTotalBalanceCached.forceExpire(addr);
      }
      throw error;
    }
  };

  forceExpireInMemoryAddressBalance = (address: string) => {
    // preferenceService.removeAddressBalance(address);
    return this.getTotalBalanceCached.forceExpire(address);
  };

  isInMemoryAddressBalanceExpired = (address: string) => {
    return this.getTotalBalanceCached.isExpired(address);
  };

  /**
   * @deprecatedgetPersistedBalanceAboutCacheMap
   */
  getAddressCacheBalance = async (address: string | undefined) => {
    if (!address) return null;

    try {
      const balance = await balanceDbService.queryBalance(address);

      if (balance) {
        return balance;
      }
    } catch (error) {
      // fallback to legacy preference cache below
    }

    const legacyBalance = preferenceService.getBalanceAboutCacheByAddress(
      address
    )?.totalBalance;

    return legacyBalance ? normalizeBalanceCacheData(legacyBalance) : null;
  };

  getPersistedBalanceAboutCacheMap = async () => {
    const legacyCacheMap = preferenceService.getBalanceAboutCacheMap();
    let dexieBalanceMap = {} as Record<string, BalanceCacheData>;

    try {
      dexieBalanceMap = await balanceDbService.queryBalanceMap();
    } catch (error) {
      // fallback to legacy preference cache below
    }

    return {
      balanceMap: {
        ...Object.entries(legacyCacheMap.balanceMap || {}).reduce(
          (map, [address, balance]) => {
            map[address] = normalizeBalanceCacheData(balance);
            return map;
          },
          {} as Record<string, BalanceCacheData>
        ),
        ...dexieBalanceMap,
      },
      curvePointsMap: legacyCacheMap.curvePointsMap || {},
    };
  };

  isBalanceDbCacheExpired = async (address: string) => {
    let updatedAt = 0;

    try {
      updatedAt =
        (await syncDbService.getUpdatedAt({
          address,
          scene: BALANCE_SYNC_SCENE,
        })) || 0;
    } catch (error) {
      return true;
    }

    return updatedAt < Date.now() - CACHE_VALID_DURATION;
  };

  private getNetCurveCached = cached(
    'getNetCurveCached',
    async (address) => {
      const data = await openapiService.getNetCurve(address);
      preferenceService.updateBalanceAboutCache(address, { curvePoints: data });
      return data;
    },
    {
      timeout: BALANCE_LOADING_CONFS.TIMEOUT,
      maxSize: BALANCE_LOADING_CONFS.CACHE_LIMIT,
    }
  );

  getInMemoryNetCurve = (address: string, force = false) => {
    return this.getNetCurveCached.fn([address], address, force);
  };

  forceExpireInMemoryNetCurve = (address: string) => {
    // preferenceService.removeCurvePoints(address);
    return this.getNetCurveCached.forceExpire(address);
  };

  isInMemoryNetCurveExpired = (address: string) => {
    return this.getNetCurveCached.isExpired(address);
  };

  setHasOtherProvider = (val: boolean) =>
    preferenceService.setHasOtherProvider(val);
  getHasOtherProvider = () => preferenceService.getHasOtherProvider();

  getExternalLinkAck = () => preferenceService.getExternalLinkAck();

  setExternalLinkAck = (ack) => preferenceService.setExternalLinkAck(ack);

  getLocale = () => preferenceService.getLocale();
  setLocale = (locale: string) => preferenceService.setLocale(locale);

  getCurrencyStore = () => currencyService.getStore();
  syncCurrencyList = (force = false) => currencyService.syncCurrencyList(force);
  getCurrency = () => currencyService.getCurrency();
  setCurrency = (currency: string) => currencyService.setCurrency(currency);

  getThemeMode = () => preferenceService.getThemeMode();
  setThemeMode = (themeMode: DARK_MODE_TYPE) =>
    preferenceService.setThemeMode(themeMode);

  isReserveGasOnSendToken = () => preferenceService.isReserveGasOnSendToken();
  setReserveGasOnSendToken = (val: boolean) =>
    preferenceService.setPreferencePartials({ reserveGasOnSendToken: val });

  enablePwdForNonWhitelistedTx = (enabled: boolean) => {
    preferenceService.setPreferencePartials({
      isEnabledPwdForNonWhitelistedTx: enabled,
    });
  };

  enableExtraFeeProtection = enableExtraFeeProtection;
  disableExtraFeeProtection = disableExtraFeeProtection;

  enableDappAccount = (enabled: boolean) => {
    preferenceService.setPreferencePartials({ isEnabledDappAccount: enabled });
    const currentAccount = preferenceService.getCurrentAccount();
    const sites = permissionService.getSites();
    sites.forEach((site) => {
      if (enabled) {
        if (site.isConnected) {
          permissionService.setSite({
            ...site,
            account: currentAccount,
          });
        }
      } else {
        permissionService.setSite({
          ...site,
          account: undefined,
        });
      }
    });
    sessionService.broadcastEvent(
      'accountsChanged',
      currentAccount?.address ? [currentAccount?.address] : [],
      undefined,
      undefined
    );
  };

  setBiometricUnlock = (payload: {
    enabled: boolean;
    credentialId?: string;
    encryptedPassword?: string;
    iv?: string;
  }) => {
    if (!payload.enabled) {
      preferenceService.clearBiometricUnlockStorage();
      return;
    }

    preferenceService.setPreferencePartials({
      biometricUnlockEnabled: true,
      biometricUnlockCredentialId: payload.credentialId || '',
      biometricUnlockEncryptedPassword: payload.encryptedPassword || '',
      biometricUnlockIv: payload.iv || '',
    });
  };

  setUnlockPreferredMethod = (method: UnlockPreferredMethod) => {
    if (!['password', 'biometric'].includes(method)) {
      return;
    }
    preferenceService.setPreferencePartials({
      unlockPreferredMethod: method,
    });
  };

  getLastTimeSendToken = () => preferenceService.getLastTimeSendToken();
  setLastTimeSendToken = (token: TokenItem) =>
    preferenceService.setLastTimeSendToken(token);

  getTokenApprovalChain = (address: string) =>
    preferenceService.getTokenApprovalChain(address);

  setTokenApprovalChain = (address: string, chain: CHAINS_ENUM) => {
    preferenceService.setTokenApprovalChain(address, chain);
  };

  getNFTApprovalChain = (address: string) =>
    preferenceService.getNFTApprovalChain(address);

  setNFTApprovalChain = (address: string, chain: CHAINS_ENUM) => {
    preferenceService.setNFTApprovalChain(address, chain);
  };

  getLastSelectedSwapPayToken = preferenceService.getLastSelectedSwapPayToken;
  setLastSelectedSwapPayToken = preferenceService.setLastSelectedSwapPayToken;

  getLastSelectedGasTopUpChain = preferenceService.getLastSelectedGasTopUpChain;
  setLastSelectedGasTopUpChain = preferenceService.setLastSelectedGasTopUpChain;

  getAddressSortStoreValue = preferenceService.getAddressSortStoreValue;
  setAddressSortStoreValue = preferenceService.setAddressSortStoreValue;

  getLastSelectedSwapChain = swapService.getSelectedChain;
  setLastSelectedSwapChain = swapService.setSelectedChain;
  getSelectedFromToken = swapService.getSelectedFromToken;
  getSelectedToToken = swapService.getSelectedToToken;
  setSelectedFromToken = swapService.setSelectedFromToken;
  setSelectedToToken = swapService.setSelectedToToken;

  getSwap = swapService.getSwap;

  getSwapPreferMEVGuarded = swapService.getSwapPreferMEVGuarded;
  setSwapPreferMEVGuarded = swapService.setSwapPreferMEVGuarded;
  setAutoSlippage = swapService.setAutoSlippage;
  setIsCustomSlippage = swapService.setIsCustomSlippage;
  setSlippage = swapService.setSlippage;
  getRecentSwapToTokens = swapService.getRecentSwapToTokens;
  setRecentSwapToToken = swapService.setRecentSwapToToken;

  getStorageItem = <Key extends PersistedStoreKey>(
    key: Key
  ): PersistedStoreMap[Key] => {
    switch (key) {
      case 'bridge':
        return bridgeService.getBridgeData() as PersistedStoreMap[Key];
      case 'contactBook':
        return contactBookService.getContactsByMap() as PersistedStoreMap[Key];
      case 'currency':
        return currencyService.getStore() as PersistedStoreMap[Key];
      case 'pendingExtensionUpdate':
        return extensionUpdateService.store as PersistedStoreMap[Key];
      case 'openapi':
        return getOpenapiStore() as PersistedStoreMap[Key];
      case 'rpc':
        return RPCService.getCustomRPCStore() as PersistedStoreMap[Key];
      case 'removedTokens':
        return removedTokensService.store as PersistedStoreMap[Key];
      case 'swap':
        return swapService.getSwap() as PersistedStoreMap[Key];
      case 'whitelist':
        return whitelistService.getStore() as PersistedStoreMap[Key];
      default:
        throw new Error(`Unknown persisted store: ${String(key)}`);
    }
  };

  getStorageSnapshot = <Key extends PersistedStoreKey>(
    key: Key
  ): PersistedStoreSnapshot<Key> => ({
    origin: getPersistStoreOrigin(),
    revision: getPersistStoreRevision(key),
    state: this.getStorageItem(key),
  });

  setStorageItem = <Key extends PersistedStoreKey>(
    key: Key,
    partials: PersistedStorePatch<Key>,
    clearedKeys?: string[]
  ) => {
    if (!partials || typeof partials !== 'object') {
      throw new Error(`Invalid persisted store value: ${String(key)}`);
    }
    // Port messages are JSON-serialized, so keys the caller set to `undefined`
    // never arrive. Put them back before patching, otherwise clearing a field
    // is a silent no-op. Each store still validates the resulting patch.
    const patch = { ...partials } as Record<string, unknown>;
    if (Array.isArray(clearedKeys)) {
      clearedKeys.forEach((clearedKey) => {
        if (typeof clearedKey === 'string') {
          patch[clearedKey] = undefined;
        }
      });
    }

    switch (key) {
      case 'bridge':
        bridgeService.patchStore(patch as PersistedStorePatch<'bridge'>);
        return;
      case 'contactBook':
        contactBookService.patchStore(
          patch as PersistedStorePatch<'contactBook'>
        );
        return;
      case 'currency':
        currencyService.patchStore(patch as PersistedStorePatch<'currency'>);
        return;
      case 'pendingExtensionUpdate':
        extensionUpdateService.patchStore(
          patch as PersistedStorePatch<'pendingExtensionUpdate'>
        );
        return;
      case 'openapi':
        return patchOpenapiStore(patch as PersistedStorePatch<'openapi'>);
      case 'rpc': {
        const changedChains = RPCService.patchStore(
          patch as PersistedStorePatch<'rpc'>
        );
        changedChains.forEach(this.syncCustomTestnetRPC);
        return;
      }
      case 'swap':
        swapService.patchStore(patch as PersistedStorePatch<'swap'>);
        return;
      case 'removedTokens':
        removedTokensService.patchStore(
          patch as PersistedStorePatch<'removedTokens'>
        );
        return;
      case 'whitelist':
        whitelistService.patchStore(patch as PersistedStorePatch<'whitelist'>);
        return;
      default:
        throw new Error(`Unknown persisted store: ${String(key)}`);
    }
  };

  setRedirect2Points = RabbyPointsService.setRedirect2Points;
  setRabbyPointsSignature = RabbyPointsService.setSignature;
  getRabbyPointsSignature = RabbyPointsService.getSignature;
  clearRabbyPointsSignature = RabbyPointsService.clearSignature;

  addHDKeyRingLastAddAddrTime = HDKeyRingLastAddAddrTimeService.addUnixRecord;
  getHDKeyRingLastAddAddrTimeStore = HDKeyRingLastAddAddrTimeService.getStore;

  getBridgeData = bridgeService.getBridgeData;
  getBridgeAggregators = bridgeService.getBridgeAggregators;
  setBridgeAggregators = bridgeService.setBridgeAggregators;
  getBridgeUnlimitedAllowance = bridgeService.getUnlimitedAllowance;
  setBridgeUnlimitedAllowance = bridgeService.setUnlimitedAllowance;
  setBridgeSelectedChain = bridgeService.setSelectedChain;
  setBridgeSelectedFromToken = bridgeService.setSelectedFromToken;
  setBridgeSelectedToToken = bridgeService.setSelectedToToken;
  getBridgeSortIncludeGasFee = bridgeService.getBridgeSortIncludeGasFee;
  setBridgeSortIncludeGasFee = bridgeService.setBridgeSortIncludeGasFee;
  setBridgeSettingFirstOpen = bridgeService.setBridgeSettingFirstOpen;

  getGasAccountData(): GasAccountServiceStore;
  getGasAccountData<K extends keyof GasAccountServiceStore>(
    key: K
  ): GasAccountServiceStore[K];
  getGasAccountData(key?: keyof GasAccountServiceStore) {
    return key
      ? gasAccountService.getGasAccountData(key)
      : gasAccountService.getGasAccountData();
  }
  getGasAccountSig = gasAccountService.getGasAccountSig;
  setGasAccountSig = gasAccountService.setGasAccountSig;
  discoverGasAccountRuntimeState = async (
    options?: { force?: boolean } | null
  ) => {
    const NON_SWITCHABLE_GAS_ACCOUNT_TYPES = new Set<string>([
      KEYRING_CLASS.WATCH,
      KEYRING_CLASS.GNOSIS,
      KEYRING_CLASS.CoboArgus,
    ]);

    const isGasAccountSwitchableType = (type?: string) =>
      !!type && !NON_SWITCHABLE_GAS_ACCOUNT_TYPES.has(type);

    const visibleAccounts = (
      await this.getAllVisibleAccountsArray()
    ).filter((account) => isGasAccountSwitchableType(account.type));

    const currentGasAccount = gasAccountService.getGasAccountData('account');

    const accountsWithCachedBalance = await Promise.all(
      visibleAccounts.map(async (account) => {
        const cachedBalance = await this.getAddressCacheBalance(
          account.address
        );

        return {
          account,
          balance: Number(cachedBalance?.total_usd_value || 0),
        };
      })
    );
    const accounts = sortBy(accountsWithCachedBalance, [
      (item) => -item.balance,
    ])
      .slice(
        0,
        GAS_ACCOUNT_DISCOVERY_TOP_BALANCE_ACCOUNT_LIMIT > 0
          ? GAS_ACCOUNT_DISCOVERY_TOP_BALANCE_ACCOUNT_LIMIT
          : accountsWithCachedBalance.length
      )
      .map((item) => item.account);
    const currentGasAccountInVisibleAccounts = currentGasAccount
      ? visibleAccounts.find(
          (account) =>
            isSameAddress(account.address, currentGasAccount.address) &&
            account.type === currentGasAccount.type
        )
      : undefined;

    if (
      currentGasAccountInVisibleAccounts &&
      !accounts.some(
        (account) =>
          isSameAddress(
            account.address,
            currentGasAccountInVisibleAccounts.address
          ) && account.type === currentGasAccountInVisibleAccounts.type
      )
    ) {
      accounts.push(currentGasAccountInVisibleAccounts);
    }

    return discoverGasAccountRuntimeState(accounts, options);
  };
  handleGasAccountLoginSuccess = async (
    signature: string,
    account: Account,
    options?: {
      redirectToGasAccount?: boolean;
    }
  ) => {
    await syncGasAccountLoginSuccess(signature, account, options);
  };

  getCloseTipsChains = OfflineChainsService.getCloseTipsChains;
  setCloseTipsChains = OfflineChainsService.setCloseTipsChains;

  getRetryTxType = bgRetryTxMethods.getRetryTxType;
  setRetryTxType = bgRetryTxMethods.setRetryTxType;
  retryTxReset = bgRetryTxMethods.retryTxReset;
  getRetryTxRecommendNonce = bgRetryTxMethods.getRetryTxRecommendNonce;
  setRetryTxRecommendNonce = bgRetryTxMethods.setRetryTxRecommendNonce;
  getTxFailedResult = bgRetryTxMethods.getTxFailedResult;

  private syncCustomTestnetRPC = (chainEnum: CHAINS_ENUM) => {
    const chain = findChain({ enum: chainEnum });
    if (!chain?.isTestnet) return;

    const rpc = RPCService.getRPCByChain(chainEnum);
    if (rpc?.enable && RPCService.hasCustomRPC(chainEnum)) {
      customTestnetService.setCustomRPC({
        chainId: chain.id,
        url: rpc.url,
      });
    } else {
      customTestnetService.removeCustomRPC(chain.id);
    }
  };

  setCustomRPC = (chainEnum: CHAINS_ENUM, url: string) => {
    RPCService.setRPC(chainEnum, url);
    this.syncCustomTestnetRPC(chainEnum);
  };
  removeCustomRPC = (chainEnum: CHAINS_ENUM) => {
    RPCService.removeCustomRPC(chainEnum);
    this.syncCustomTestnetRPC(chainEnum);
  };
  getAllCustomRPC = RPCService.getAllRPC;
  getCustomRpcByChain = RPCService.getRPCByChain;
  pingCustomRPC = RPCService.ping;
  setRPCEnable = (chainEnum: CHAINS_ENUM, enable: boolean) => {
    RPCService.setRPCEnable(chainEnum, enable);
    this.syncCustomTestnetRPC(chainEnum);
  };
  validateRPC = async (url: string, chainId: number) => {
    const chain = findChain({
      id: chainId,
    });
    if (!chain) throw new Error(`ChainId ${chainId} is not supported`);
    const [_, rpcChainId] = await Promise.all([
      RPCService.ping(chain.enum),
      RPCService.request(url, 'eth_chainId', []),
    ]);
    return chainId === Number(rpcChainId);
  };

  hasCustomRPC = RPCService.hasCustomRPC;

  syncDefaultRPC = RPCService.syncDefaultRPC;

  /* chains */
  getSavedChains = () => preferenceService.getSavedChains();
  saveChain = (id: string) => preferenceService.saveChain(id);
  updateChain = (list: string[]) => preferenceService.updateChain(list);
  /* connectedSites */

  getConnectedSite = permissionService.getConnectedSite;
  getSite = permissionService.getSite;
  getConnectedSites = permissionService.getConnectedSites;
  getSites = permissionService.getSites;
  setRecentConnectedSites = (sites: ConnectedSite[]) => {
    permissionService.setRecentConnectedSites(sites);
  };
  getRecentConnectedSites = () => {
    return permissionService.getRecentConnectedSites();
  };
  getCurrentSite = (tabId: number, domain: string): ConnectedSite | null => {
    const { origin, name, icon } =
      sessionService.getSession(`${tabId}-${domain}`) || {};
    if (!origin) {
      return null;
    }
    const site = permissionService.getSite(origin);
    if (site) {
      return site;
    }
    return {
      origin,
      name: name!,
      icon: icon!,
      chain: CHAINS_ENUM.ETH,
      isConnected: false,
      isSigned: false,
      isTop: false,
    };
  };
  getCurrentConnectedSite = (tabId: number, domain: string) => {
    const session = sessionService.getSession(`${tabId}-${domain}`);
    if (session) {
      return permissionService.getWithoutUpdate(session.origin);
    } else {
      return null;
    }
  };
  setSite = (
    data: ConnectedSite,
    options?: {
      shouldBroadcastEvent?: false;
    }
  ) => {
    const chainItem = findChain({ enum: data.chain });
    if (!chainItem) {
      throw new Error(`[wallet::setSite] Chain ${data.chain} is not supported`);
    }
    if (data.isConnected && !data.account) {
      data.account = preferenceService.getCurrentAccount();
    }
    permissionService.setSite(data);
    broadcastChainChanged({
      origin: data.origin,
      chain: chainItem,
    });
  };

  setSiteAccount = ({
    origin,
    account,
  }: {
    origin: string;
    account?: Account | null;
  }) => {
    const site = permissionService.getSite(origin);
    if (!site) {
      return;
    }
    const _account = account || preferenceService.getCurrentAccount();

    site.account = _account
      ? pick(_account, 'address', 'type', 'brandName')
      : undefined;
    permissionService.setSite(site);

    if (site?.isConnected) {
      sessionService.broadcastEvent(
        'accountsChanged',
        site?.account?.address ? [site.account.address.toLowerCase()] : [],
        site.origin,
        undefined
      );
    }
  };

  updateSiteBasicInfo = async (origin: string | string[]) => {
    if (!origin?.length) {
      return [];
    }

    const origins = Array.isArray(origin) ? origin : [origin];
    const infoList = await this.openapi.getDappsInfo({
      ids: origins.map((item) => item.replace(/^https?:\/\//, '')),
    });

    return origins
      .map((origin) => {
        const local = permissionService.getSite(origin);
        const id = origin.replace(/^https?:\/\//, '');
        const info = infoList.find((item) => item.id === id) || {
          id,
          name: local?.name || '',
          logo_url: local?.icon || '',
          description: '',
          user_range: '',
          tags: [],
          chain_ids: [],
        };
        if (local) {
          const item: ConnectedSite = {
            ...local,
            info,
          };
          permissionService.setSite(item);
          return item;
        }
      })
      .filter((v): v is ConnectedSite => !!v);
  };
  removePreferMetamask = (origin: string) => {
    const site = permissionService.getSite(origin);
    if (!site?.preferMetamask) {
      return;
    }
    const prevIsDefaultWallet = preferenceService.getIsDefaultWallet(
      site?.origin
    );
    site.preferMetamask = false;
    permissionService.setSite(site);
    const currentIsDefaultWallet = preferenceService.getIsDefaultWallet(origin);
    const hasOtherProvider = preferenceService.getHasOtherProvider();
    if (prevIsDefaultWallet !== currentIsDefaultWallet && hasOtherProvider) {
      sessionService.broadcastEvent(
        'defaultWalletChanged',
        currentIsDefaultWallet ? 'rabby' : 'metamask',
        site.origin,
        undefined
      );
    }
  };
  updateConnectSite = (origin: string, data: ConnectedSite) => {
    const chainItem = findChain({ enum: data.chain });

    if (!chainItem) {
      throw new Error(
        `[wallet::updateConnectSite] Chain ${data.chain} is not supported`
      );
    }

    permissionService.updateConnectSite(origin, data);

    broadcastChainChanged({
      origin: data.origin,
      chain: chainItem,
    });
  };
  addConnectedSiteV2 = permissionService.addConnectedSiteV2;
  removeAllRecentConnectedSites = () => {
    const sites = permissionService
      .getRecentConnectedSites()
      .filter((item) => !item.isTop);
    sites.forEach((item) => {
      this.removeConnectedSite(item.origin);
    });
  };
  removeConnectedSite = (origin: string) => {
    sessionService.broadcastEvent('accountsChanged', [], origin);
    permissionService.removeConnectedSite(origin);
  };
  getSitesByDefaultChain = permissionService.getSitesByDefaultChain;
  /**
   * @deprecated
   */
  getPreferMetamaskSites = permissionService.getPreferMetamaskSites;
  getMetamaskModeSites = permissionService.getMetamaskModeSites;
  addMetamaskModeSite = (site: ConnectedSite) => {
    permissionService.setSite({
      ...site,
      isMetamaskMode: true,
    });
    metamaskModeService.localSites.push(
      site.origin.replace(/^https?:\/\//, '')
    );
  };
  removeMetamaskModeSite = (site: ConnectedSite) => {
    permissionService.setSite({
      ...site,
      isMetamaskMode: false,
    });
    metamaskModeService.localSites = metamaskModeService.localSites.filter(
      (item) => item !== site.origin.replace(/^https?:\/\//, '')
    );
  };
  topConnectedSite = (origin: string) =>
    permissionService.topConnectedSite(origin);
  unpinConnectedSite = (origin: string) =>
    permissionService.unpinConnectedSite(origin);
  favoriteWebsite = (origin: string) =>
    permissionService.favoriteWebsite(origin);
  unFavoriteWebsite = (origin: string) =>
    permissionService.unFavoriteWebsite(origin);
  /* keyrings */

  clearKeyrings = () => keyringService.clearKeyrings();

  getSafePendingTransactions = async (
    address: string,
    networkId: string,
    nonce: number
  ) => {
    const pendingTxs = await Safe.getPendingTransactions(
      address,
      networkId,
      nonce
    );
    return pendingTxs;
  };

  importGnosisAddress = async (address: string, networkIds: string[]) => {
    let keyring, isNewKey;
    const keyringType = KEYRING_CLASS.GNOSIS;
    try {
      keyring = this.#getKeyringByType(keyringType);
    } catch {
      const GnosisKeyring = keyringService.getKeyringClassForType(keyringType);
      keyring = new GnosisKeyring({});
      isNewKey = true;
    }

    keyring.setAccountToAdd(address);
    keyring.setNetworkIds(address, networkIds);
    await keyringService.addNewAccount(keyring);
    if (isNewKey) {
      await keyringService.addKeyring(keyring);
    }
    (keyring as GnosisKeyring).on(TransactionBuiltEvent, (data) => {
      eventBus.emit(EVENTS.broadcastToUI, {
        method: TransactionBuiltEvent,
        params: data,
      });
      (keyring as GnosisKeyring).on(TransactionConfirmedEvent, (data) => {
        eventBus.emit(EVENTS.broadcastToUI, {
          method: TransactionConfirmedEvent,
          params: data,
        });
      });
    });
    return this._setCurrentAccountFromKeyring(keyring, -1);
  };

  fetchGnosisChainList = (address: string) => {
    if (!isAddress(address)) {
      return Promise.reject(new Error(t('background.error.invalidAddress')));
    }
    return Promise.all(
      ensureChainListValid(GNOSIS_SUPPORT_CHAINS).map(async (chainEnum) => {
        const chain = findChain({ enum: chainEnum });
        try {
          const safe = await createSafeService({
            address,
            networkId: chain!.network,
          });
          const owners = await safe.getOwners();
          if (owners) {
            return chain;
          }
        } catch (e) {
          console.error(e);
          return null;
        }
      })
    ).then((chains) => chains.filter((chain): chain is Chain => !!chain));
  };

  syncAllGnosisNetworks = async () => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (!keyring) {
      return;
    }
    await Promise.all(
      Object.keys(keyring.networkIdsMap).map((address) =>
        this.syncGnosisNetworks(address)
      )
    );
  };

  syncGnosisNetworks = async (address: string) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (!keyring) {
      return;
    }
    const networks = keyring.networkIdsMap[address.toLowerCase()];
    const chainList = await this.fetchGnosisChainList(address);
    const nextNetworks = uniq(
      (networks || []).concat(chainList.map((chain) => chain.network))
    ).filter((networkId) => {
      const chain = findChain({ networkId });
      return chain && GNOSIS_SUPPORT_CHAINS.includes(chain.enum);
    });
    const isSame = isEqual(sortBy(networks), sortBy(nextNetworks));
    if (isSame) {
      return;
    }
    keyring.setNetworkIds(address, nextNetworks);
    await keyringService.persistAllKeyrings();
  };

  clearGnosisTransaction = () => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (keyring.currentTransaction || keyring.safeInstance) {
      keyring.currentTransaction = null;
      keyring.safeInstance = null;
    }
  };

  clearGnosisMessage = () => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (keyring.currentSafeMessage || keyring.safeInstance) {
      keyring.currentSafeMessage = null;
      keyring.safeInstance = null;
    }
  };

  /**
   * @deprecated
   */
  getGnosisNetworkId = (address: string) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    const networkId = keyring.networkIdMap[address.toLowerCase()];
    if (networkId === undefined) {
      throw new Error(`Address ${address} is not in keyring"`);
    }
    return networkId;
  };

  getGnosisNetworkIds = (address: string) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    const networkId = keyring.networkIdsMap[address.toLowerCase()];
    if (networkId === undefined) {
      throw new Error(`Address ${address} is not in keyring"`);
    }
    return networkId;
  };

  getGnosisTransactionHash = () => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (keyring.currentTransaction) {
      return keyring.getTransactionHash();
    }
    return null;
  };

  getGnosisTransactionSignatures = (expectedHash?: string) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    keyring.assertExpectedTransactionHash(expectedHash);
    if (keyring.currentTransaction) {
      const sigs = Array.from(keyring.currentTransaction.signatures.values());
      return sigs.map((sig) => ({ data: sig.data, signer: sig.signer }));
    }
    return [];
  };

  setGnosisTransactionHash = (hash: string) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    keyring.currentTransactionHash = hash;
  };

  buildGnosisTransaction = async (
    safeAddress: string,
    account: Account,
    tx,
    version: string,
    networkId: string
  ) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (keyring) {
      const currentProvider = new EthereumProvider();
      currentProvider.currentAccount = account.address;
      currentProvider.currentAccountType = account.type;
      currentProvider.currentAccountBrand = account.brandName;
      currentProvider.chainId = networkId;
      // Return this build's hash; another build can replace the shared state
      // before this async controller resumes.
      return keyring.buildTransaction(
        safeAddress,
        tx,
        new ethers.providers.Web3Provider(currentProvider),
        version,
        networkId
      );
    } else {
      throw new Error(t('background.error.notFoundGnosisKeyring'));
    }
  };

  validateGnosisTransaction = async (
    {
      account,
      tx,
      version,
      networkId,
    }: {
      account: Account;
      tx;
      version: string;
      networkId: string;
    },
    hash: string
  ) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (keyring) {
      buildinProvider.currentProvider.currentAccount = account.address;
      buildinProvider.currentProvider.currentAccountType = account.type;
      buildinProvider.currentProvider.currentAccountBrand = account.brandName;
      buildinProvider.currentProvider.chainId = networkId;
      return keyring.validateTransaction(
        {
          address: account.address,
          transaction: tx,
          provider: new ethers.providers.Web3Provider(
            buildinProvider.currentProvider
          ),
          version,
          networkId,
        },
        hash
      );
    } else {
      throw new Error(t('background.error.notFoundGnosisKeyring'));
    }
  };

  postGnosisTransaction = (expectedHash?: string) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (!keyring || !keyring.currentTransaction) {
      throw new Error(t('background.error.notFoundTxGnosisKeyring'));
    }
    return keyring.postTransaction(expectedHash);
  };

  getGnosisAllPendingTxs = async (address: string) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (!keyring) {
      throw new Error(t('background.error.notFoundGnosisKeyring'));
    }
    const networks = keyring.networkIdsMap[address];
    if (!networks || !networks.length) {
      return null;
    }
    const results = await Promise.all(
      networks.map(async (networkId) => {
        return gnosisPQueue.add(async () => {
          try {
            const safe = await createSafeService({
              networkId: networkId,
              address,
            });
            const { results } = await safe.getPendingTransactions();
            return {
              networkId,
              txs: results,
            };
          } catch (e) {
            console.error(e);
            return {
              networkId,
              txs: [],
            };
          }
        });
      })
    );

    const total = results.reduce((t, item) => {
      return t + item.txs.length;
    }, 0);

    return {
      total,
      results,
    };
  };

  getGnosisAllPendingMessages = async (address: string) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (!keyring) {
      throw new Error(t('background.error.notFoundGnosisKeyring'));
    }
    const networks = keyring.networkIdsMap[address.toLowerCase()];
    if (!networks || !networks.length) {
      return null;
    }
    const safeAddress = toChecksumAddress(address);
    const results = await Promise.all(
      networks.map(async (networkId) => {
        return gnosisPQueue.add(async () => {
          try {
            const safe = await createSafeService({
              networkId: networkId,
              address: safeAddress,
            });
            const threshold = await safe.getThreshold();
            const { results } = await safe.getMessages();
            return {
              networkId,
              messages: results.filter(
                (item) => item.confirmations.length < threshold
              ),
            };
          } catch (e) {
            console.error(e);
            return {
              networkId,
              messages: [],
            };
          }
        });
      })
    );

    const total = results.reduce((t, item) => {
      return t + item.messages.length;
    }, 0);

    return {
      total,
      results,
    };
  };

  getGnosisPendingTxs = async (address: string, networkId: string) => {
    if (!networkId) {
      return [];
    }
    const safe = await createSafeService({
      networkId: networkId,
      address,
    });
    const { results } = await safe.getPendingTransactions();
    return results;
  };

  getGnosisOwners = async (
    account: Account,
    safeAddress: string,
    version: string,
    networkId: string
  ) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (!keyring) throw new Error(t('background.error.notFoundGnosisKeyring'));
    const currentProvider = new EthereumProvider();
    currentProvider.currentAccount = account.address;
    currentProvider.currentAccountType = account.type;
    currentProvider.currentAccountBrand = account.brandName;
    currentProvider.chainId = networkId;

    const owners = await keyring.getOwners(
      safeAddress,
      version,
      new ethers.providers.Web3Provider(currentProvider),
      networkId
    );
    return owners;
  };

  signGnosisTransaction = (account: Account) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (keyring.currentTransaction && keyring.safeInstance) {
      buildinProvider.currentProvider.currentAccount = account.address;
      buildinProvider.currentProvider.currentAccountType = account.type;
      buildinProvider.currentProvider.currentAccountBrand = account.brandName;
      return keyring.confirmTransaction({
        safeAddress: keyring.safeInstance.safeAddress,
        transaction: keyring.currentTransaction,
        networkId: keyring.safeInstance.network,
        provider: new ethers.providers.Web3Provider(
          buildinProvider.currentProvider
        ),
      });
    }
  };

  checkGnosisTransactionCanExec = async () => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (keyring.currentTransaction && keyring.safeInstance) {
      const threshold = await keyring.safeInstance.getThreshold();
      return keyring.currentTransaction.signatures.size >= threshold;
    }
    return false;
  };

  execGnosisTransaction = async (account: Account) => {
    try {
      const keyring: GnosisKeyring = this.#getKeyringByType(
        KEYRING_CLASS.GNOSIS
      );
      if (keyring.currentTransaction && keyring.safeInstance) {
        const currentProvider = new EthereumProvider();
        currentProvider.currentAccount = account.address;
        currentProvider.currentAccountType = account.type;
        currentProvider.currentAccountBrand = account.brandName;
        currentProvider.chainId = keyring.safeInstance.network;
        await keyring.execTransaction({
          safeAddress: keyring.safeInstance.safeAddress,
          transaction: keyring.currentTransaction,
          networkId: keyring.safeInstance.network,
          provider: new ethers.providers.Web3Provider(currentProvider),
        });
      }
    } catch (e) {
      console.error(e);
      throw e;
    }
  };

  gnosisGenerateTypedData = (
    expectedHash: string,
    approvalId: string,
    nonce: number
  ) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (!keyring) throw new Error(t('background.error.notFoundGnosisKeyring'));
    const approval = notificationService.getApproval();
    const params = approval?.data.params;
    const proposalHash = params?.$ctx?.safeTxHash;
    const typedData = keyring.generateTypedData(expectedHash);
    if (
      !keyringService.isUnlocked() ||
      !approvalId ||
      approval?.id !== approvalId ||
      approval.data.approvalComponent !== 'SignTx' ||
      !expectedHash ||
      !typedData ||
      typedData.message.nonce !== nonce ||
      (params?.data[0].isViewGnosisSafe &&
        (!proposalHash ||
          proposalHash.toLowerCase() !== expectedHash.toLowerCase() ||
          Number(keyring.safeInstance?.network) !==
            Number(params.data[0].chainId))) ||
      `0x${TypedDataUtils.eip712Hash(
        typedData as any,
        SignTypedDataVersion.V4
      ).toString('hex')}`.toLowerCase() !== expectedHash.toLowerCase()
    ) {
      throw ethErrors.provider.userRejectedRequest(
        'The Safe proposal changed. Please review it again.'
      );
    }
    return typedData;
  };

  gnosisAddConfirmation = async (
    address: string,
    signature: string,
    expectedHash?: string
  ) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (!keyring) throw new Error(t('background.error.notFoundGnosisKeyring'));
    if (!keyring.currentTransaction) {
      throw new Error(t('background.error.notFoundTxGnosisKeyring'));
    }
    await keyring.addConfirmation(address, signature, expectedHash);
  };

  gnosisAddPureSignature = async (
    address: string,
    signature: string,
    expectedHash?: string
  ) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (!keyring) throw new Error(t('background.error.notFoundGnosisKeyring'));
    if (!keyring.currentTransaction) {
      throw new Error(t('background.error.notFoundTxGnosisKeyring'));
    }
    await keyring.addPureSignature(address, signature, expectedHash);
  };

  gnosisAddSignature = async (
    address: string,
    signature: string,
    expectedHash?: string
  ) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (!keyring) throw new Error(t('background.error.notFoundGnosisKeyring'));
    if (!keyring.currentTransaction) {
      throw new Error(t('background.error.notFoundTxGnosisKeyring'));
    }
    await keyring.addSignature(address, signature, expectedHash);
  };

  buildGnosisMessage = async ({
    account,
    safeAddress,
    networkId,
    version,
    message,
  }: {
    safeAddress: string;
    account: Account;
    version: string;
    networkId: string;
    message: string | Record<string, any>;
  }) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (keyring) {
      const currentProvider = new EthereumProvider();
      currentProvider.currentAccount = account.address;
      currentProvider.currentAccountType = account.type;
      currentProvider.currentAccountBrand = account.brandName;
      currentProvider.chainId = networkId;
      return keyring.buildMessage({
        address: safeAddress,
        provider: new ethers.providers.Web3Provider(currentProvider),
        version,
        networkId,
        message: message as any,
      });
    } else {
      throw new Error(t('background.error.notFoundGnosisKeyring'));
    }
  };

  getGnosisSafeMessageInfo = () => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (!keyring) {
      throw new Error(t('background.error.notFoundGnosisKeyring'));
    }
    return keyring.getMessageInfo();
  };

  addGnosisMessage = async ({
    signerAddress,
    signature,
  }: {
    signerAddress: string;
    signature: string;
  }) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (!keyring) throw new Error(t('background.error.notFoundGnosisKeyring'));
    return keyring.addMessage({
      signerAddress,
      signature,
    });
  };

  addGnosisMessageSignature = async ({
    signerAddress,
    signature,
  }: {
    signerAddress: string;
    signature: string;
  }) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (!keyring) throw new Error(t('background.error.notFoundGnosisKeyring'));
    return keyring.addMessageSignature({
      signerAddress,
      signature,
    });
  };

  handleGnosisMessage = async ({
    signerAddress,
    signature,
  }: {
    signerAddress: string;
    signature: string;
  }) => {
    const sigs = this.getGnosisMessageSignatures();
    if (sigs.length > 0) {
      await wallet.addGnosisMessageSignature({
        signature: signature,
        signerAddress: signerAddress,
      });
    } else {
      await wallet.addGnosisMessage({
        signature: signature,
        signerAddress: signerAddress,
      });
    }
  };

  addPureGnosisMessageSignature = async ({
    signerAddress,
    signature,
  }: {
    signerAddress: string;
    signature: string;
  }) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (!keyring) throw new Error(t('background.error.notFoundGnosisKeyring'));
    return keyring.addPureMessageSignature({
      signerAddress,
      signature,
    });
  };

  getGnosisMessage = async ({
    chainId,
    messageHash,
  }: {
    chainId: number;
    messageHash: string;
  }) => {
    return Safe.getMessage(messageHash, String(chainId));
  };

  getGnosisMessageHash = async ({
    safeAddress,
    chainId,
    message,
  }: {
    safeAddress: string;
    chainId: number;
    message: string | Record<string, any>;
  }) => {
    const safe = await createSafeService({
      address: safeAddress,
      networkId: String(chainId),
    });
    return safe.getSafeMessageHash(hashSafeMessage(message as any));
  };

  getGnosisMessageSignatures = () => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (keyring.currentSafeMessage) {
      const sigs = Array.from(keyring.currentSafeMessage.signatures.values());
      return sigs.map((sig) => ({ data: sig.data, signer: sig.signer }));
    }
    return [];
  };

  validateGnosisMessage = async (
    {
      address,
      chainId,
      message,
    }: {
      address: string;
      chainId: number;
      message: string | Record<string, any>;
    },
    hash: string
  ) => {
    const keyring: GnosisKeyring = this.#getKeyringByType(KEYRING_CLASS.GNOSIS);
    if (!keyring) {
      throw new Error(t('background.error.notFoundGnosisKeyring'));
    }

    if (
      !keyring.accounts.find(
        (account) => account.toLowerCase() === address.toLowerCase()
      )
    ) {
      throw new Error('Can not find this address');
    }
    const checksumAddress = toChecksumAddress(address);

    const safe = await createSafeService({
      address: checksumAddress,
      networkId: String(chainId),
    });
    const currentSafeMessageHash = await safe.getSafeMessageHash(
      hashSafeMessage(message as any)
    );
    return currentSafeMessageHash === hash;
  };

  hasConfirmSafeSelfHost = (networkId: string) => {
    return preferenceService.hasConfirmSafeSelfHost(networkId);
  };

  setConfirmSafeSelfHost = (networkId: string) => {
    preferenceService.setConfirmSafeSelfHost(networkId);
  };

  /**
   * @description add address as watch only account, and DON'T set it as current account
   */
  addWatchAddressOnly = async (address: string) => {
    let keyring, isNewKey;
    const keyringType = KEYRING_CLASS.WATCH;
    try {
      keyring = this.#getKeyringByType(keyringType);
    } catch {
      const WatchKeyring = keyringService.getKeyringClassForType(keyringType);
      keyring = new WatchKeyring();
      isNewKey = true;
    }

    keyring.setAccountToAdd(address);
    await keyringService.addNewAccount(keyring);
    if (isNewKey) {
      await keyringService.addKeyring(keyring);
    }

    return keyring;
  };

  importWatchAddress = async (address: string) => {
    try {
      const keyring = await this.addWatchAddressOnly(address);
      return this._setCurrentAccountFromKeyring(keyring, -1);
    } catch (error) {
      if (error.message?.includes?.('duplicate')) {
        throw new Error(
          JSON.stringify({
            address,
            anchor: 'DuplicateAccountError',
          })
        );
      } else {
        throw error;
      }
    }
  };

  getWalletConnectTransportErrorCode = () =>
    getWalletConnectTransportErrorCode();

  getWalletConnectStatus = (address: string, brandName: string) => {
    const keyringType = KEYRING_CLASS.WALLETCONNECT;
    try {
      const keyring: WalletConnectKeyring = this.#getKeyringByType(keyringType);
      if (keyring) {
        return keyring.getConnectorStatus(address, brandName);
      }
    } catch (e) {
      // ignore
    }
    return null;
  };

  getWalletConnectSessionStatus = (address: string, brandName: string) => {
    const keyringType =
      brandName === KEYRING_CLASS.Coinbase
        ? KEYRING_CLASS.Coinbase
        : KEYRING_CLASS.WALLETCONNECT;
    try {
      const keyring: WalletConnectKeyring = this.#getKeyringByType(keyringType);
      if (keyring) {
        return keyring.getSessionStatus(address, brandName);
      }
    } catch (e) {
      // ignore
    }
    return null;
  };

  getWalletConnectSessionNetworkDelay = (
    address: string,
    brandName: string
  ) => {
    const keyringType = KEYRING_CLASS.WALLETCONNECT;
    const keyring: WalletConnectKeyring = this.#getKeyringByType(keyringType);
    if (keyring) {
      return keyring.getSessionNetworkDelay(address, brandName);
    }
    return null;
  };

  getWalletConnectSessionAccount = (address: string, brandName: string) => {
    const keyringType =
      brandName === KEYRING_CLASS.Coinbase
        ? KEYRING_CLASS.Coinbase
        : KEYRING_CLASS.WALLETCONNECT;
    try {
      const keyring: WalletConnectKeyring = this.#getKeyringByType(keyringType);
      if (keyring) {
        return keyring.getSessionAccount(address, brandName);
      }
    } catch (e) {
      // ignore
    }
    return null;
  };

  walletConnectSwitchChain = async (account: Account, chainId: number) => {
    const keyringType =
      account.brandName === KEYRING_CLASS.Coinbase
        ? KEYRING_CLASS.Coinbase
        : KEYRING_CLASS.WALLETCONNECT;
    try {
      const keyring = this.#getKeyringByType(keyringType);
      if (keyring) {
        await keyring.switchEthereumChain(
          account.brandName,
          chainId,
          account.address
        );
      }
    } catch (e) {
      // ignore
      console.log('walletconnect error', e);
      this.killWalletConnectConnector(account.address, account.brandName, true);
    }
    return null;
  };

  _currentWalletConnectStashId?: undefined | null | number;

  initWalletConnect = async (
    brandName: string,
    curStashId?: number | null,
    chainId = 1
  ) => {
    if (!curStashId && this._currentWalletConnectStashId) {
      curStashId = this._currentWalletConnectStashId;
    }
    let keyring: WalletConnectKeyring, isNewKey;
    const keyringType = KEYRING_CLASS.WALLETCONNECT;
    try {
      if (curStashId !== null && curStashId !== undefined) {
        keyring = stashKeyrings[curStashId];
        isNewKey = false;
      } else {
        keyring = this.#getKeyringByType(keyringType);
      }
    } catch {
      const WalletConnect = keyringService.getKeyringClassForType(keyringType);
      keyring = new WalletConnect(GET_WALLETCONNECT_CONFIG());
      isNewKey = true;
    }
    keyring.initConnector(
      brandName,
      getChainList('mainnet').map((item) => item.id)
    );
    let stashId = curStashId;
    if (isNewKey) {
      stashId = this.addKeyringToStash(keyring);
      eventBus.addEventListener(
        EVENTS.WALLETCONNECT.INIT,
        ({ address, brandName, type }) => {
          if (type !== KEYRING_CLASS.WALLETCONNECT) {
            return;
          }
          (keyring as WalletConnectKeyring).init(
            address,
            brandName,
            allChainIds
          );
        }
      );
      (keyring as WalletConnectKeyring).on('inited', (uri) => {
        clearWalletConnectTransportError();
        eventBus.emit(EVENTS.broadcastToUI, {
          method: EVENTS.WALLETCONNECT.INITED,
          params: { uri },
        });
      });

      keyring.on('transport_error', reportWalletConnectTransportError);

      keyring.on('statusChange', (data) => {
        eventBus.emit(EVENTS.broadcastToUI, {
          method: EVENTS.WALLETCONNECT.STATUS_CHANGED,
          params: data,
        });
        if (!preferenceService.getPopupOpen()) {
          setPageStateCacheWhenPopupClose(data);
        }
      });

      keyring.on('sessionStatusChange', (data) => {
        eventBus.emit(EVENTS.broadcastToUI, {
          method: EVENTS.WALLETCONNECT.SESSION_STATUS_CHANGED,
          params: data,
        });
      });
      keyring.on('sessionAccountChange', (data) => {
        eventBus.emit(EVENTS.broadcastToUI, {
          method: EVENTS.WALLETCONNECT.SESSION_ACCOUNT_CHANGED,
          params: data,
        });
      });
      keyring.on('sessionNetworkDelay', (data) => {
        eventBus.emit(EVENTS.broadcastToUI, {
          method: EVENTS.WALLETCONNECT.SESSION_NETWORK_DELAY,
          params: data,
        });
      });
      keyring.on('error', (error) => {
        console.error(error);
        Sentry.captureException(error);
      });
    }
    this._currentWalletConnectStashId = stashId;
    return {
      stashId,
    };
  };

  killWalletConnectConnector = async (
    address: string,
    brandName: string,
    resetConnect: boolean,
    silent?: boolean
  ) => {
    try {
      const keyringType =
        brandName === KEYRING_CLASS.Coinbase
          ? KEYRING_CLASS.Coinbase
          : KEYRING_CLASS.WALLETCONNECT;
      const keyring: WalletConnectKeyring = this.#getKeyringByType(keyringType);
      if (keyring) {
        await keyring.closeConnector({ address, brandName }, silent);
        // reset onAfterConnect
        // if (resetConnect) keyring.resetConnect();
      }
    } catch (e) {
      // ignore me
    }
  };

  getCommonWalletConnectInfo = (address: string) => {
    const keyringType = KEYRING_CLASS.WALLETCONNECT;
    const keyring: WalletConnectKeyring = this.#getKeyringByType(keyringType);
    if (keyring) {
      return keyring.getCommonWalletConnectInfo(address);
    }
    return;
  };

  importWalletConnect = async (
    address: string,
    brandName: string,
    bridge?: string,
    stashId?: number,
    realBrandName?: string,
    realBrandUrl?: string
  ) => {
    try {
      let keyring: WalletConnectKeyring, isNewKey;
      const keyringType = KEYRING_CLASS.WALLETCONNECT;
      try {
        keyring = this.#getKeyringByType(keyringType);
      } catch {
        if (stashId !== null && stashId !== undefined) {
          keyring = stashKeyrings[stashId];
        } else {
          const WalletConnectKeyring = keyringService.getKeyringClassForType(
            keyringType
          );
          keyring = new WalletConnectKeyring(GET_WALLETCONNECT_CONFIG());
        }
        isNewKey = true;
      }

      keyring.setAccountToAdd({
        address,
        brandName,
        realBrandName,
        realBrandUrl,
      });

      if (isNewKey) {
        await keyringService.addKeyring(keyring);
      }

      await keyringService.addNewAccount(keyring);

      this.clearPageStateCache();
      return this._setCurrentAccountFromKeyring(keyring, -1);
    } catch (error) {
      if (error.message?.includes?.('duplicate')) {
        throw new Error(
          JSON.stringify({
            address,
            anchor: 'DuplicateAccountError',
          })
        );
      } else {
        throw error;
      }
    }
  };

  gridPlusIsConnect = () => {
    const keyringType = KEYRING_CLASS.HARDWARE.GRIDPLUS;
    const keyring = this.#getKeyringByType(keyringType);
    if (keyring) {
      return keyring.isUnlocked();
    }
    return null;
  };

  getPrivateKey = async (
    password: string,
    { address, type }: { address: string; type: string }
  ) => {
    await this.verifyPassword(password);
    const keyring = await keyringService.getKeyringForAccount(address, type);
    if (!keyring) return null;
    return await keyring.exportAccount(address);
  };

  getMnemonics = async (password: string, address: string) => {
    await this.verifyPassword(password);
    const keyring = await keyringService.getKeyringForAccount(
      address,
      KEYRING_CLASS.MNEMONIC
    );
    const serialized = await keyring.serialize();
    const seedWords = serialized.mnemonic;

    return seedWords;
  };

  checkSeedPhraseBackup = async (address: string) => {
    const keyring = await keyringService.getKeyringForAccount(
      address,
      KEYRING_CLASS.MNEMONIC
    );

    return keyring.hasBackup == null ? true : keyring.hasBackup;
  };

  backupSeedPhraseConfirmed = async (
    value: string,
    type: 'address' | 'publickey' = 'address'
  ) => {
    const keyring =
      type === 'publickey'
        ? await this.#getMnemonicKeyring(type, value)
        : await keyringService.getKeyringForAccount(
            value,
            KEYRING_CLASS.MNEMONIC
          );
    if (!keyring) {
      throw new Error('Keyring not found');
    }

    keyring.hasBackup = true;
    await keyringService.persistAllKeyrings();
  };

  clearAddressPendingTransactions = (address: string, chainId?: number) => {
    transactionHistoryService.clearPendingTransactions(address, chainId);
    transactionWatcher.clearPendingTx(address, chainId);
    transactionBroadcastWatchService.clearPendingTx(address, chainId);
    return;
  };

  removeLocalPendingTx = ({
    address,
    nonce,
    chainId,
  }: {
    address: string;
    nonce: number;
    chainId: number;
  }) => {
    transactionHistoryService.removeLocalPendingTx({
      address,
      nonce,
      chainId,
    });
    transactionWatcher.removeLocalPendingTx({
      address,
      nonce,
      chainId,
    });
    transactionBroadcastWatchService.removeLocalPendingTx({
      address,
      nonce,
      chainId,
    });
    return;
  };

  clearAddressTransactions = (address: string) => {
    transactionHistoryService.removeList(address);
    return;
  };

  validatePrivateKey = async (data: string) => {
    const privateKey = stripHexPrefix(data);
    const buffer = Buffer.from(privateKey, 'hex');

    const error = new Error(t('background.error.invalidPrivateKey'));
    try {
      if (!isValidPrivate(buffer)) {
        throw error;
      }
    } catch {
      throw error;
    }
  };

  importPrivateKeys = async (dataList: string[]) => {
    const privateKeys = dataList.map((item) => stripHexPrefix(item));

    for (const privateKey of privateKeys) {
      const buffer = Buffer.from(privateKey, 'hex');
      const error = new Error(t('background.error.invalidPrivateKey'));

      try {
        if (!isValidPrivate(buffer)) {
          throw error;
        }
      } catch {
        throw error;
      }
    }

    const {
      keyrings,
      duplicateAddresses,
    } = await keyringService.importPrivateKeys(privateKeys);
    const accounts = await Promise.all(
      keyrings.map((keyring) => this._getAccountFromKeyring(keyring))
    );
    const lastAccount = accounts[accounts.length - 1];

    if (lastAccount) {
      preferenceService.setCurrentAccount(lastAccount);
    }

    return {
      accounts,
      duplicateAddresses,
    };
  };

  importPrivateKey = async (data) => {
    const privateKey = stripHexPrefix(data);
    const buffer = Buffer.from(privateKey, 'hex');

    const error = new Error(t('background.error.invalidPrivateKey'));
    try {
      if (!isValidPrivate(buffer)) {
        throw error;
      }
    } catch {
      throw error;
    }

    const keyring = await keyringService.importPrivateKey(privateKey);
    return this._setCurrentAccountFromKeyring(keyring);
  };

  // json format is from "https://github.com/SilentCicero/ethereumjs-accounts"
  // or "https://github.com/ethereum/wiki/wiki/Web3-Secret-Storage-Definition"
  // for example: https://www.myetherwallet.com/create-wallet
  importJson = async (content: string, password: string) => {
    try {
      JSON.parse(content);
    } catch {
      throw new Error(t('background.error.invalidJson'));
    }

    let wallet: Wallet;
    try {
      wallet = await thirdparty.fromEtherWallet(content, password);
    } catch (e) {
      wallet = await Wallet.fromV3(content, password, true);
    }

    const privateKey = wallet.getPrivateKeyString();
    const keyring = await keyringService.importPrivateKey(
      stripHexPrefix(privateKey)
    );
    return this._setCurrentAccountFromKeyring(keyring);
  };
  generateMnemonic = () => keyringService.generateMnemonic();
  getPreMnemonics = () => keyringService.getPreMnemonics();
  generatePreMnemonic = () => keyringService.generatePreMnemonic();
  removePreMnemonics = () => keyringService.removePreMnemonics();
  createKeyringWithMnemonics = async (
    mnemonic: string,
    options?: {
      hasBackup?: boolean;
    }
  ) => {
    const keyring = await keyringService.createKeyringWithMnemonics(
      mnemonic,
      options
    );
    keyringService.removePreMnemonics();
    // return this._setCurrentAccountFromKeyring(keyring);
  };

  getHiddenAddresses = () => preferenceService.getHiddenAddresses();
  showAddress = (type: string, address: string) =>
    preferenceService.showAddress(type, address);
  hideAddress = (type: string, address: string, brandName: string) => {
    preferenceService.hideAddress(type, address, brandName);
    const current = preferenceService.getCurrentAccount();
    if (current?.address === address && current.type === type) {
      this.resetCurrentAccount();
    }
  };

  clearWatchMode = async () => {
    const keyrings: WatchKeyring[] = await keyringService.getKeyringsByType(
      KEYRING_CLASS.WATCH
    );
    let addresses: string[] = [];
    for (let i = 0; i < keyrings.length; i++) {
      const keyring = keyrings[i];
      const accounts = await keyring.getAccounts();
      addresses = [...addresses, ...accounts];
    }
    await Promise.all(
      addresses.map((address) =>
        this.removeAddress(address, KEYRING_CLASS.WATCH)
      )
    );
  };

  getAccountByAddress = async (address: string) => {
    const addressList = await keyringService.getAllAdresses();
    const accounts = addressList.filter((item) => {
      return isSameAddress(item.address, address);
    });
    return last(
      sortBy(accounts, (item) => {
        if (item.type === KEYRING_TYPE.WatchAddressKeyring) {
          return 0;
        } else if (item.type === KEYRING_TYPE.WalletConnectKeyring) {
          return 1;
        } else {
          return 2;
        }
      })
    );
  };

  hasAddress = (address: string) => {
    return keyringService.hasAddress(address);
  };

  removeAddress = async (
    address: string,
    type: string,
    brand?: string,
    removeEmptyKeyrings?: boolean
  ) => {
    await this.killWalletConnectConnector(address, brand || type, true, true);

    if (removeEmptyKeyrings) {
      const keyring = await keyringService.getKeyringForAccount(address, type);
      this.removeMnemonicKeyringFromStash(keyring);
    }

    await keyringService.removeAccount(
      address,
      type,
      brand,
      removeEmptyKeyrings
    );
    if (!(await keyringService.hasAddress(address))) {
      contactBookService.removeAlias(address);
      whitelistService.removeWhitelist(address);
      transactionHistoryService.removeList(address);
      signTextHistoryService.removeList(address);
      preferenceService.removeHighlightedAddress({
        address,
        brandName: brand || type,
      });
      preferenceService.removeAddressBalance(address);
      preferenceService.removeCurvePoints(address);
      perpsService.removeAgentWallet(address);
      this.forceExpireInMemoryAddressBalance(address);
    }
    const sites = permissionService.getSites();
    sites.forEach((item) => {
      if (
        item.account &&
        isSameAccount(item.account, { address, type, brandName: brand || type })
      ) {
        item.account = undefined;
        this.removeConnectedSite(item.origin);
      }
    });

    const current = preferenceService.getCurrentAccount();
    if (
      current?.address === address &&
      current.type === type &&
      current.brandName === brand
    ) {
      await this.resetCurrentAccount();
    }

    syncDbService.deleteForAddress(address);
    historyDbService.deleteForAddress(address);
    tokenDbService.deleteForAddress(address);
    defiDbService.deleteForAddress(address);
    appChainDbService.deleteForAddress(address);
    balanceDbService.deleteForAddress(address);
    nftDbService.deleteForAddress(address);
  };

  removeAddresses = async (
    payloads: [string, string, string | undefined, boolean | undefined][]
  ) => {
    await Promise.all(
      payloads.map(([address, type, brand, removeEmptyKeyrings]) =>
        this.removeAddress(address, type, brand, removeEmptyKeyrings)
      )
    );
  };

  removeContactInfo = (address: string) => {
    contactBookService.removeAlias(address);
  };

  resetCurrentAccount = async () => {
    const [account] = await this.getAccounts();
    if (account) {
      preferenceService.setCurrentAccount(account);
    } else {
      preferenceService.setCurrentAccount(null);
    }
  };

  getKeyringByMnemonic = (
    mnemonic: string,
    passphrase = ''
  ): HdKeyring | undefined => {
    const keyring = keyringService.keyrings.find((item) => {
      return (
        item.type === KEYRING_CLASS.MNEMONIC &&
        item.mnemonic === mnemonic &&
        item.checkPassphrase(passphrase)
      );
    });

    keyring?.setPassphrase(passphrase);

    return keyring;
  };

  #getMnemonicKeyringByAddress = (address: string) => {
    return keyringService.keyrings.find((item) => {
      return (
        item.type === KEYRING_CLASS.MNEMONIC &&
        item.mnemonic &&
        item.accounts.includes(address)
      );
    });
  };

  removeMnemonicsKeyRingByPublicKey = async (publicKey: string) => {
    this.removePublicKeyFromStash(publicKey);
    keyringService.removeKeyringByPublicKey(publicKey);
  };

  #getMnemonicKeyRingFromPublicKey = (publicKey: string) => {
    const targetKeyring = keyringService.keyrings?.find((item) => {
      if (
        item.type === KEYRING_CLASS.MNEMONIC &&
        item.mnemonic &&
        item.publicKey === publicKey
      ) {
        return true;
      }
      return false;
    });

    return targetKeyring;
  };

  getMnemonicKeyRingFromPublicKey = async (
    password: string,
    publicKey: string
  ) => {
    await this.verifyPassword(password);
    return this.#getMnemonicKeyRingFromPublicKey(publicKey);
  };

  getMnemonicFromPublicKey = async (password: string, publicKey: string) => {
    await this.verifyPassword(password);
    const targetKeyring = this.#getMnemonicKeyRingFromPublicKey(publicKey);
    if (!targetKeyring) {
      throw new Error('Keyring not found');
    }

    return targetKeyring.mnemonic;
  };

  getMnemonicKeyRingIdFromPublicKey = (publicKey: string) => {
    const targetKeyring = this.#getMnemonicKeyRingFromPublicKey(publicKey);
    let keyringId;
    if (targetKeyring) {
      keyringId = this.updateKeyringInStash(targetKeyring);
    }
    return keyringId;
  };

  getMnemonicByAddress = async (password: string, address: string) => {
    await this.verifyPassword(password);
    const keyring = this.#getMnemonicKeyringByAddress(address);
    if (!keyring) {
      throw new Error(t('background.error.notFoundKeyringByAddress'));
    }
    return keyring.mnemonic;
  };

  #getMnemonicKeyring = async (
    type: 'address' | 'publickey',
    value: string
  ) => {
    let keyring;
    if (type === 'address') {
      keyring = await this.#getMnemonicKeyringByAddress(value);
    } else {
      keyring = this.#getMnemonicKeyRingFromPublicKey(value);
    }

    if (!keyring) {
      throw new Error(t('background.error.notFoundKeyringByAddress'));
    }

    return keyring;
  };

  getMnemonicKeyringIfNeedPassphrase = async (
    type: 'address' | 'publickey',
    value: string
  ) => {
    const keyring = await this.#getMnemonicKeyring(type, value);
    return keyring.needPassphrase;
  };

  getMnemonicKeyringPassphrase = async (
    type: 'address' | 'publickey',
    value: string
  ) => {
    const keyring = await this.#getMnemonicKeyring(type, value);
    return keyring.passphrase;
  };

  checkPassphraseBelongToMnemonic = async (
    type: 'address' | 'publickey',
    value: string,
    passphrase: string
  ) => {
    const keyring = await this.#getMnemonicKeyring(type, value);
    const result = keyring.checkPassphrase(passphrase);
    if (result) {
      keyring.setPassphrase(passphrase);
    }
    return result;
  };

  getMnemonicAddressInfo = async (address: string) => {
    const keyring = this.#getMnemonicKeyringByAddress(address);
    if (!keyring) {
      throw new Error(t('background.error.notFoundKeyringByAddress'));
    }
    return await keyring.getInfoByAddress(address);
  };

  validateMnemonic = (mnemonic: string) => {
    return HdKeyring.validateMnemonic(mnemonic);
  };

  generateKeyringWithMnemonic = async (
    mnemonic: string,
    passphrase: string
  ) => {
    // keep passphrase is empty string if not set
    passphrase = passphrase || '';

    if (!HdKeyring.validateMnemonic(mnemonic)) {
      throw new Error(t('background.error.invalidMnemonic'));
    }
    // If import twice use same keyring
    let keyring = this.getKeyringByMnemonic(mnemonic, passphrase);
    const result = {
      keyringId: null as number | null,
      isExistedKR: false,
    };
    if (!keyring) {
      const Keyring = keyringService.getKeyringClassForType(
        KEYRING_CLASS.MNEMONIC
      );

      keyring = new Keyring({ mnemonic, passphrase });
      keyringService.updateHdKeyringIndex(keyring);
      result.keyringId = this.addKeyringToStash(keyring);
      keyringService.addKeyring(keyring);
    } else {
      result.isExistedKR = true;
      result.keyringId = this.updateKeyringInStash(keyring);
    }

    return result;
  };

  slip39GetThreshold = (secretShares: string[]) => {
    return HdKeyring.slip39GetThreshold(secretShares);
  };

  slip39DecodeMnemonic = (secretShare: string) => {
    return HdKeyring.slip39DecodeMnemonic(secretShare);
  };

  addKeyringToStash = (keyring) => {
    const stashId = nextStashId++;
    stashKeyrings[stashId] = keyring;

    return stashId;
  };

  updateKeyringInStash = (keyring) => {
    let keyringId = Object.keys(stashKeyrings).find((key) => {
      return (
        stashKeyrings[key].mnemonic === keyring.mnemonic &&
        stashKeyrings[key].publicKey === keyring.publicKey
      );
    }) as number | undefined;

    if (!keyringId) {
      keyringId = this.addKeyringToStash(keyring);
    }

    return Number(keyringId);
  };

  removeMnemonicKeyringFromStash = (keyring) => {
    const keyringId = Object.keys(stashKeyrings).find((key) => {
      return (
        stashKeyrings[key]?.mnemonic &&
        stashKeyrings[key].mnemonic === keyring.mnemonic
      );
    });
    if (keyringId) {
      delete stashKeyrings[keyringId];
    }
  };

  removePublicKeyFromStash = (publicKey: string) => {
    const keyring = this.#getMnemonicKeyRingFromPublicKey(publicKey);
    if (keyring) {
      this.removeMnemonicKeyringFromStash(keyring);
    }
  };

  addKeyring = async (
    keyringId: keyof typeof stashKeyrings,
    byImport = true
  ) => {
    const keyring = stashKeyrings[keyringId];
    if (keyring) {
      keyring.byImport = byImport;
      // If keyring exits, just save
      if (keyringService.keyrings.find((item) => item === keyring)) {
        await keyringService.persistAllKeyrings();
      } else {
        await keyringService.addKeyring(keyring);
      }
      this._setCurrentAccountFromKeyring(keyring, -1);
    } else {
      throw new Error(t('background.error.addKeyring404'));
    }
  };

  checkHasMnemonic = () => {
    try {
      const keyring = this.#getKeyringByType(KEYRING_CLASS.MNEMONIC);
      return !!keyring.mnemonic;
    } catch (e) {
      return false;
    }
  };

  /**
   * @deprecated
   */
  deriveNewAccountFromMnemonic = async () => {
    const keyring = this.#getKeyringByType(KEYRING_CLASS.MNEMONIC);

    const result = await keyringService.addNewAccount(keyring);
    this._setCurrentAccountFromKeyring(keyring, -1);
    return result;
  };

  deriveNextAccountFromMnemonicByPublicKey = async (publicKey: string) => {
    const keyring = this.#getMnemonicKeyRingFromPublicKey(publicKey);
    if (!keyring) {
      throw new Error(t('background.error.notFoundKeyringByAddress'));
    }

    const accounts = await keyringService.addNewAccount(keyring);
    const nextAddress = accounts[accounts.length - 1];
    this._setCurrentAccountFromKeyring(keyring, -1);
    HDKeyRingLastAddAddrTimeService.addUnixRecord(publicKey);

    return {
      address: nextAddress,
      alias: this.getAlianName(nextAddress) || '',
      publicKey,
    };
  };

  getAccountsCount = async () => {
    const accounts = await keyringService.getAccounts();
    return accounts.filter((x) => x).length;
  };

  getTypedAccounts = async (type) => {
    return Promise.all(
      keyringService.keyrings
        .map((keyring) => new DisplayKeyring(keyring))
        .filter((keyring) => !type || keyring.type === type)
        .map((keyring) => keyringService.displayForKeyring(keyring))
    );
  };

  getAllVisibleAccounts: () => Promise<DisplayedKeryring[]> = async () => {
    const typedAccounts = await keyringService.getAllTypedVisibleAccounts();

    return typedAccounts.map((account) => ({
      ...account,
      keyring: new DisplayKeyring(account.keyring),
    }));
  };

  getAllVisibleAccountsArray: () => Promise<Account[]> = () => {
    return keyringService.getAllVisibleAccountsArray();
  };

  getAllClassAccounts: () => Promise<DisplayedKeryring[]> = async () => {
    const typedAccounts = await keyringService.getAllTypedAccounts();

    return typedAccounts.map((account) => ({
      ...account,
      keyring: new DisplayKeyring(account.keyring),
    }));
  };

  changeAccount = (account: Account) => {
    preferenceService.setCurrentAccount(account);
    if (notificationService.currentApproval) {
      notificationService.rejectAllApprovals();
      notificationService.clear();
    }
  };

  authorizeLedgerHIDPermission = async () => {
    const keyring = keyringService.getKeyringByType(
      KEYRING_CLASS.HARDWARE.LEDGER
    );
    if (!keyring) return;
    await keyring.authorizeHIDPermission();
    await keyringService.persistAllKeyrings();
  };

  authorizeImKeyHIDPermission = async () => {
    const keyring = keyringService.getKeyringByType(
      KEYRING_CLASS.HARDWARE.IMKEY
    );
    if (!keyring) return;
    await keyring.authorizeHIDPermission();
    await keyringService.persistAllKeyrings();
  };

  authorizeOneKeyHIDPermission = async () => {
    const keyring = keyringService.getKeyringByType(
      KEYRING_CLASS.HARDWARE.ONEKEY
    );
    if (!keyring) return;
    await keyringService.persistAllKeyrings();
  };

  cancelOneKeySigning = async (address: string) => {
    const keyring = await keyringService.getKeyringForAccount(
      address,
      KEYRING_CLASS.HARDWARE.ONEKEY
    );
    await keyring.cancel();
  };

  checkLedgerHasHIDPermission = () => {
    const keyring = keyringService.getKeyringByType(
      KEYRING_CLASS.HARDWARE.LEDGER
    );
    if (!keyring) return false;
    return keyring.hasHIDPermission;
  };

  connectHardware = async ({
    type,
    hdPath,
    needUnlock = false,
    isWebHID = false,
  }: {
    type: string;
    hdPath?: string;
    needUnlock?: boolean;
    isWebHID?: boolean;
  }) => {
    let keyring;
    let stashKeyringId: number | null = null;
    const lockGeneration = oneKeyLockGeneration;
    let isNew = false;
    try {
      keyring = this.#getKeyringByType(type);
    } catch {
      const Keyring = keyringService.getKeyringClassForType(type);
      keyring = new Keyring(
        (await hasBridge(type))
          ? {
              bridge: await getKeyringBridge(type),
            }
          : undefined
      );
      isNew = true;
    }

    if (
      type === KEYRING_CLASS.HARDWARE.ONEKEY &&
      lockGeneration !== oneKeyLockGeneration
    ) {
      throw Object.assign(
        new Error('Wallet import session expired. Please try again.'),
        {
          code: KEYRING_IMPORT_EXPIRED,
        }
      );
    }
    Object.keys(stashKeyrings).forEach((key) => {
      const kr = stashKeyrings[key];
      if (kr.type === keyring.type) {
        stashKeyringId = Number(key);
      }
    });
    if (!stashKeyringId) {
      stashKeyringId = nextStashId++;
      stashKeyrings[stashKeyringId] = keyring;
    } else {
      if (isNew) {
        stashKeyrings[stashKeyringId] = keyring;
      }
    }

    if (type === KEYRING_CLASS.HARDWARE.ONEKEY) {
      // The next getAddresses call uses this exact import handle.
      keyring = stashKeyrings[stashKeyringId];
      keyring.beginImport();
    }

    if (hdPath && keyring.setHdPath) {
      keyring.setHdPath(hdPath);
    }

    if (needUnlock) {
      await keyring?.unlock?.();
      if (
        !isNew &&
        type === KEYRING_CLASS.HARDWARE.GRIDPLUS &&
        keyring?.consumePairingCredsRefreshed?.()
      ) {
        await keyringService.persistAllKeyrings();
      }
    }

    return stashKeyringId;
  };

  acquireKeystoneMemStoreData = async () => {
    const keyringType = KEYRING_CLASS.HARDWARE.KEYSTONE;
    const keyring: KeystoneKeyring = this.#getKeyringByType(keyringType);
    if (keyring) {
      const interaction = keyring.getInteraction();
      // Listen once: the keyring now also pushes each new sign request, so a
      // listener per waiting-page mount would broadcast it many times.
      if (!keystoneMemStoreForwarded.has(interaction)) {
        keystoneMemStoreForwarded.add(interaction);
        interaction.on(MemStoreDataReady, (request) => {
          eventBus.emit(EVENTS.broadcastToUI, {
            method: EVENTS.QRHARDWARE.ACQUIRE_MEMSTORE_SUCCEED,
            params: {
              request,
            },
          });
        });
      }
      interaction.emit(AcquireMemeStoreData);
    }
  };

  submitQRHardwareCryptoHDKey = async (
    cbor: string,
    keyringId?: number | null
  ) => {
    let keyring;
    let stashKeyringId: number | null = null;
    const keyringType = KEYRING_CLASS.HARDWARE.KEYSTONE;
    if (keyringId !== null && keyringId !== undefined) {
      keyring = stashKeyrings[keyringId];
    } else {
      try {
        keyring = this.#getKeyringByType(keyringType);
      } catch {
        const keystoneKeyring = keyringService.getKeyringClassForType(
          keyringType
        );
        keyring = new keystoneKeyring({
          bridge: await getKeyringBridge(keyringType),
        });
        stashKeyringId = nextStashId++;
        stashKeyrings[stashKeyringId] = keyring;
      }
    }

    keyring.readKeyring();
    await keyring.submitCryptoHDKey(cbor);
    return keyringId ?? stashKeyringId;
  };

  submitQRHardwareCryptoAccount = async (
    cbor: string,
    keyringId?: number | null
  ) => {
    let keyring;
    let stashKeyringId: number | null = null;
    const keyringType = KEYRING_CLASS.HARDWARE.KEYSTONE;
    if (keyringId !== null && keyringId !== undefined) {
      keyring = stashKeyrings[keyringId];
    } else {
      try {
        keyring = this.#getKeyringByType(keyringType);
      } catch {
        const keystoneKeyring = keyringService.getKeyringClassForType(
          keyringType
        );
        keyring = new keystoneKeyring({
          bridge: await getKeyringBridge(keyringType),
        });
        stashKeyringId = nextStashId++;
        stashKeyrings[stashKeyringId] = keyring;
      }
    }
    keyring.readKeyring();
    await keyring.submitCryptoAccount(cbor);
    return keyringId ?? stashKeyringId;
  };

  submitQRHardwareSignature = async (
    requestId: string,
    cbor: string,
    address?: string
  ) => {
    const account = await preferenceService.getCurrentAccount();
    const keyring = await keyringService.getKeyringForAccount(
      address ? address : account!.address,
      KEYRING_CLASS.HARDWARE.KEYSTONE
    );
    return await keyring.submitSignature(requestId, cbor);
  };

  signPersonalMessage = async (
    type: string,
    from: string,
    data: string,
    options?: any
  ) => {
    const keyring = await keyringService.getKeyringForAccount(from, type);
    const signingOptions = options
      ? omit(options, ['signingOperation'])
      : options;
    const res = await keyringService.signPersonalMessage(
      keyring,
      { from, data },
      signingOptions
    );
    eventBus.emit(EVENTS.broadcastToUI, {
      method: EVENTS.SIGN_FINISHED,
      params: {
        success: true,
        data: res,
        signingOperation: options?.signingOperation,
      },
    });
    return res;
  };

  signPersonalMessageWithUI = async (
    type: string,
    from: string,
    data: string,
    options?: any
  ) => {
    const fn = () =>
      waitSignComponentAmounted().then(() => {
        this.signPersonalMessage(type, from, data as any, options);
      });

    notificationService.setCurrentRequestDeferFn(fn);
    return fn();
  };

  signTypedData = async (
    type: string,
    from: string,
    data: Record<string, any>,
    options?: any
  ) => {
    const boundOneKey =
      type === KEYRING_CLASS.HARDWARE.ONEKEY && !!options?.sourceApprovalId;
    const waitingId = boundOneKey
      ? notificationService.getApproval()?.id
      : undefined;
    const keyring = await keyringService.getKeyringForAccount(from, type);
    const approval = notificationService.getApproval();
    assertApprovalSigningBinding(approval, { type, from, data, options });
    if (boundOneKey && (!waitingId || waitingId !== approval?.id)) {
      throw ethErrors.provider.userRejectedRequest(
        'The signing approval is no longer current.'
      );
    }
    const signingOptions = options
      ? omit(options, [
          'sourceApprovalId',
          'approvalComponent',
          'signingOperation',
        ])
      : options;
    const res = await keyringService.signTypedMessage(
      keyring,
      { from, data },
      signingOptions
    );
    eventBus.emit(EVENTS.broadcastToUI, {
      method: EVENTS.SIGN_FINISHED,
      params: {
        success: true,
        data: res,
        signingOperation: options?.signingOperation,
        ...(waitingId && { approvalId: waitingId }),
      },
    });
    return res;
  };

  /**
   * signTypedData when UI is mounted, and can retry if needed
   */
  signTypedDataWithUI = async (
    type: string,
    from: string,
    data: string,
    options?: any
  ) => {
    const boundOneKey =
      type === KEYRING_CLASS.HARDWARE.ONEKEY && !!options?.sourceApprovalId;
    const fn = () => {
      let waitingId: string | undefined;
      const waitForUI = boundOneKey
        ? () =>
            waitSignComponentAmounted(undefined, (mountedId) => {
              const current = notificationService.getApproval();
              if (current?.id === options.sourceApprovalId) return false;
              if (
                current?.data.approvalComponent !== options.approvalComponent ||
                current?.data.params?.sourceApprovalId !==
                  options.sourceApprovalId
              ) {
                // Wake the obsolete attempt so the binding check rejects it.
                return true;
              }
              if (!mountedId || current?.id !== mountedId) return false;
              waitingId = mountedId;
              return true;
            })
        : waitSignComponentAmounted;
      return signForWaitingApproval({
        type,
        from,
        data,
        options,
        getApproval: notificationService.getApproval,
        waitForUI,
        sign: () => {
          if (
            boundOneKey &&
            (!waitingId || notificationService.getApproval()?.id !== waitingId)
          ) {
            throw ethErrors.provider.userRejectedRequest(
              'The signing approval is no longer current.'
            );
          }
          return this.signTypedData(type, from, data as any, options);
        },
        onFailed: (e: any) => {
          if (
            boundOneKey &&
            (!waitingId || notificationService.getApproval()?.id !== waitingId)
          )
            return;
          eventBus.emit(EVENTS.broadcastToUI, {
            method: EVENTS.SIGN_FINISHED,
            params: {
              success: false,
              errorMsg: e?.message || JSON.stringify(e),
              signingOperation: options?.signingOperation,
              ...(waitingId && { approvalId: waitingId }),
            },
          });
        },
      });
    };

    notificationService.setCurrentRequestDeferFn(fn);
    return fn();
  };

  signTransaction = async (
    type: string,
    from: string,
    data: any,
    options?: any
  ) => {
    const keyring = await keyringService.getKeyringForAccount(from, type);
    return keyringService.signTransaction(keyring, data, from, options);
  };

  decryptMessage = async ({
    type,
    from,
    data,
    options,
  }: {
    type: string;
    from: string;
    data: string;
    options?: any;
  }) => {
    if (data.startsWith('0x')) {
      const stripped = stripHexPrefix(data);
      const buff = Buffer.from(stripped, 'hex');
      data = JSON.parse(buff.toString('utf8'));
    } else {
      data = JSON.parse(data);
    }
    const keyring = await keyringService.getKeyringForAccount(from, type);
    return keyring.decryptMessage(from, data, options);
  };

  getEncryptionPublicKey = async ({
    address,
    type,
    options,
  }: {
    address: string;
    type: string;
    options?: any;
  }) => {
    // This key comes from the same secret as the address.
    await bunkerService.beforeSign(address);
    const keyring = await keyringService.getKeyringForAccount(address, type);
    const key = await keyring.getEncryptionPublicKey(address, options);
    await bunkerService.afterSign(address).catch(() => undefined);
    return key;
  };

  requestKeyring = async (
    type: string,
    methodName: string,
    keyringId: number | null,
    ...params: any[]
  ) => {
    if (
      typeof methodName !== 'string' ||
      !REQUEST_KEYRING_METHOD_ALLOWLIST.has(methodName)
    ) {
      throw new Error(
        `requestKeyring: method ${String(methodName)} is not allowed`
      );
    }
    let keyring: any;
    if (keyringId !== null && keyringId !== undefined) {
      keyring = stashKeyrings[keyringId];
      if (!keyring) {
        throw Object.assign(
          new Error('Wallet import session expired. Please try again.'),
          { code: KEYRING_IMPORT_EXPIRED }
        );
      }
    } else {
      try {
        keyring = this.#getKeyringByType(type);
      } catch {
        const Keyring = keyringService.getKeyringClassForType(type);
        keyring = new Keyring(
          (await hasBridge(type))
            ? { bridge: await getKeyringBridge(type) }
            : undefined
        );
      }
    }
    if (keyring[methodName]) {
      return keyring[methodName].call(keyring, ...params);
    }
  };

  getKeyringIndex = async (type: string, keyringId: number | null) => {
    let keyring: any;
    if (keyringId !== null && keyringId !== undefined) {
      keyring = stashKeyrings[keyringId];
    } else {
      try {
        keyring = this.#getKeyringByType(type);
      } catch {
        const Keyring = keyringService.getKeyringClassForType(type);
        keyring = new Keyring(
          (await hasBridge(type))
            ? { bridge: await getKeyringBridge(type) }
            : undefined
        );
      }
    }
    return keyring?.index;
  };

  requestHDKeyringByMnemonics = (
    mnemonics: string,
    methodName: string,
    passphrase: string,
    ...params: any[]
  ) => {
    if (!REQUEST_KEYRING_METHOD_ALLOWLIST.has(methodName)) {
      throw new Error(
        `requestHDKeyringByMnemonics: method ${methodName} is not allowed`
      );
    }
    const keyring = this.getKeyringByMnemonic(mnemonics, passphrase);
    if (!keyring) {
      throw new Error(
        'failed to requestHDKeyringByMnemonics, no keyring found.'
      );
    }
    if (keyring[methodName]) {
      return keyring[methodName].call(keyring, ...params);
    }
  };

  activeAndPersistAccountsByMnemonics = async (
    mnemonics: string,
    passphrase: string,
    accountsToImport: Required<
      Pick<Account, 'address' | 'alianName' | 'index'>
    >[]
  ) => {
    const keyring = this.getKeyringByMnemonic(mnemonics, passphrase);
    if (!keyring) {
      throw new Error(
        '[activeAndPersistAccountsByMnemonics] no keyring found.'
      );
    }
    await this.requestHDKeyringByMnemonics(
      mnemonics,
      'activeAccounts',
      passphrase,
      accountsToImport.map((acc) => acc.index! - 1)
    );

    await keyringService.persistAllKeyrings();
    const accounts: string[] = await (keyring as any).getAccounts();

    const _account = {
      address: accountsToImport[0].address,
      type: keyring.type,
      brandName: keyring.type,
    };
    preferenceService.setCurrentAccount(_account);
  };

  unlockHardwareAccount = async (keyring, indexes, keyringId, brand?) => {
    let keyringInstance: any = null;
    try {
      keyringInstance = this.#getKeyringByType(keyring);
    } catch (e) {
      // NOTHING
    }
    if (!keyringInstance && keyringId !== null && keyringId !== undefined) {
      await keyringService.addKeyring(stashKeyrings[keyringId]);
      keyringInstance = stashKeyrings[keyringId];
    }
    if (brand && keyringInstance?.setCurrentBrand) {
      keyringInstance.setCurrentBrand(brand);
    }
    for (let i = 0; i < indexes.length; i++) {
      keyringInstance!.setAccountToUnlock(indexes[i]);
      await keyringService.addNewAccount(keyringInstance);
    }

    return this._setCurrentAccountFromKeyring(keyringInstance, -1);
  };

  getSignTextHistory = (address: string) => {
    return signTextHistoryService.getHistory(address);
  };

  // addTxExplainCache = (params: {
  //   address: string;
  //   chainId: number;
  //   nonce: number;
  //   explain: ExplainTxResponse;
  //   calcSuccess: boolean;
  //   approvalId: string;
  // }) => transactionHistoryService.addExplainCache(params);

  // getExplainCache = ({
  //   address,
  //   chainId,
  //   nonce,
  // }: {
  //   address: string;
  //   chainId: number;
  //   nonce: number;
  // }) =>
  //   transactionHistoryService.getExplainCache({
  //     address,
  //     chainId,
  //     nonce,
  //   });

  // getTxExplainCacheByApprovalId = (id: string) =>
  //   transactionHistoryService.getExplainCacheByApprovalId(id);
  getBridgeTxHistory: typeof transactionHistoryService.getBridgeTxHistory = (
    address
  ) => transactionHistoryService.getBridgeTxHistory(address);

  getRecentPendingTxHistory: typeof transactionHistoryService.getRecentPendingTxHistory = (
    address,
    type
  ) => transactionHistoryService.getRecentPendingTxHistory(address, type);
  addCacheHistoryData: typeof transactionHistoryService.addCacheHistoryData = (
    key,
    data,
    type
  ) => transactionHistoryService.addCacheHistoryData(key, data, type);
  getRecentTxHistory: typeof transactionHistoryService.getRecentTxHistory = (
    address,
    hash,
    chainId,
    type
  ) =>
    transactionHistoryService.getRecentTxHistory(address, hash, chainId, type);
  updateBridgeGasAccountTx: typeof transactionHistoryService.updateBridgeGasAccountTx = (
    params
  ) => transactionHistoryService.updateBridgeGasAccountTx(params);
  checkIsGasDepositTx: typeof transactionHistoryService.checkIsGasDepositTx = (
    params
  ) => transactionHistoryService.checkIsGasDepositTx(params);
  checkIsGasDepositTxs: typeof transactionHistoryService.checkIsGasDepositTxs = (
    params
  ) => transactionHistoryService.checkIsGasDepositTxs(params);
  getGasDepositTxKeys: typeof transactionHistoryService.getGasDepositTxKeys = () =>
    transactionHistoryService.getGasDepositTxKeys();
  completeBridgeTxHistory = (
    from_tx_id: string,
    chainId: number,
    status: BridgeTxHistoryItem['status'],
    bridgeTx?: BridgeHistory
  ) =>
    transactionHistoryService.completeBridgeTxHistory(
      from_tx_id,
      chainId,
      status,
      bridgeTx
    );

  getTransactionHistory = (address: string) =>
    transactionHistoryService.getList(address);

  loadPendingListQueue = (address: string) =>
    transactionHistoryService.loadPendingListQueue(address);

  addSigningTx = (tx: Tx) => transactionHistoryService.addSigningTx(tx);

  updateSigningTx = (
    ...args: Parameters<typeof transactionHistoryService['updateSigningTx']>
  ) => transactionHistoryService.updateSigningTx(...args);

  removeSigningTx = (id: string) =>
    transactionHistoryService.removeSigningTx(id);

  getSigningTx = (id: string) => transactionHistoryService.getSigningTx(id);

  completedTransaction = (params: {
    address: string;
    chainId: number;
    nonce: number;
    hash: string;
    success?: boolean;
    gasUsed?: number;
  }) => transactionHistoryService.completeTx(params);
  getPendingCount = (address: string) =>
    transactionHistoryService.getPendingCount(address);
  getNonceByChain = (address: string, chainId: number) =>
    transactionHistoryService.getNonceByChain(address, chainId);
  getPendingTxsByNonce = (address: string, chainId: number, nonce: number) =>
    transactionHistoryService.getPendingTxsByNonce(address, chainId, nonce);

  getSkipedTxs = async (address: string) => {
    const { pendings: pendingList } = transactionHistoryService.getList(
      address
    );
    const dict = groupBy(pendingList, (item) => item.chainId);

    const res: Record<string, { chainId: number; nonce: number }[]> = {};
    for (const [chainId, list] of Object.entries(dict)) {
      const chain = findChain({
        id: +chainId,
      });
      if (!chain) {
        continue;
      }
      const onChainNonce = await providerController.ethRpc(
        {
          data: {
            method: 'eth_getTransactionCount',
            params: [address, 'latest'],
          },
          session: INTERNAL_REQUEST_SESSION,
        },
        chain.serverId
      );
      const localNonce =
        transactionHistoryService.getNonceByChain(address, +chainId) || 0;
      for (let nonce = +onChainNonce; nonce < +localNonce; nonce++) {
        if (
          !list.find((txGroup) => {
            return +txGroup.nonce === nonce;
          })
        ) {
          if (res[chainId]) {
            res[chainId].push({ nonce, chainId: +chainId });
          } else {
            res[chainId] = [{ nonce, chainId: +chainId }];
          }
        }
      }
    }

    return res;
  };

  quickCancelTx = transactionHistoryService.quickCancelTx;

  retryPushTx = transactionHistoryService.retryPushTx;

  getTxGroup = transactionHistoryService.getTxGroup;

  getPreference = (key?: string) => {
    return preferenceService.getPreference(key);
  };

  setIsDefaultWallet = (val: boolean) => {
    preferenceService.setIsDefaultWallet(val);
    const hasOtherProvider = preferenceService.getHasOtherProvider();
    if (hasOtherProvider) {
      const sites = permissionService
        .getSites()
        .filter((item) => !item.preferMetamask);
      sites.forEach((site) => {
        sessionService.broadcastEvent(
          'defaultWalletChanged',
          val ? 'rabby' : 'metamask',
          site.origin
        );
      });
    }
    const isUnlocked = this.isUnlocked();
    if (isUnlocked) {
      if (hasOtherProvider) {
        setPopupIcon(val ? 'rabby' : 'metamask');
      } else {
        setPopupIcon('default');
      }
    } else {
      setPopupIcon('locked');
    }
  };
  isDefaultWallet = (origin?: string) =>
    preferenceService.getIsDefaultWallet(origin);

  #getKeyringByType(type) {
    const keyring = keyringService.getKeyringsByType(type)[0];

    if (keyring) {
      return keyring;
    }

    throw ethErrors.rpc.internal(`No ${type} keyring found`);
  }

  getContactsByMap() {
    return contactBookService.getContactsByMap();
  }

  listContact = (includeAlias = true) => {
    const list = contactBookService.listContacts();
    if (includeAlias) {
      return list;
    } else {
      return list.filter((item) => !item.isAlias);
    }
  };

  private async _getAccountFromKeyring(keyring, index = 0) {
    const accounts = keyring.getAccountsWithBrand
      ? await keyring.getAccountsWithBrand()
      : await keyring.getAccounts();
    const account = accounts[index < 0 ? index + accounts.length : index];

    if (!account) {
      throw new Error(t('background.error.emptyAccount'));
    }

    const _account = {
      address: typeof account === 'string' ? account : account.address,
      type: keyring.type,
      brandName: typeof account === 'string' ? keyring.type : account.brandName,
    };

    return _account;
  }

  private async _setCurrentAccountFromKeyring(keyring, index = 0) {
    const _account = await this._getAccountFromKeyring(keyring, index);
    preferenceService.setCurrentAccount(_account);

    return [_account];
  }

  getHighlightedAddresses = () => {
    return preferenceService.getHighlightedAddresses();
  };

  updateHighlightedAddresses = (list: IHighlightedAddress[]) => {
    return preferenceService.updateHighlightedAddresses(list);
  };

  getHighlightWalletList = () => {
    return preferenceService.getWalletSavedList();
  };

  updateHighlightWalletList = (list) => {
    return preferenceService.updateWalletSavedList(list);
  };

  getAlianName = (address: string) => {
    const contact = contactBookService.getContactByAddress(address);
    if (contact?.isAlias) return contact.name;
    return undefined;
  };

  updateAlianName = (address: string, name: string, cexId?: string) => {
    contactBookService.updateAlias({
      name,
      address,
      cexId,
    });
  };

  getCexId = (address: string) => {
    const contact = contactBookService.getContactByAddress(address);
    if (contact?.cexId) return contact.cexId;
    return undefined;
  };

  updateCexId = (address: string, cexId: string) => {
    contactBookService.updateCexId(address, cexId);
  };

  getAllAlianNameByMap = () => {
    return contactBookService.listAlias().reduce((res, item) => {
      if (!item.address) return res;
      return {
        ...res,
        [item.address]: item,
      };
    }, {});
  };

  getAllAlianName = () => {
    return contactBookService.listAlias();
  };

  generateCacheAliasNames = async ({
    addresses,
    keyringType,
  }: {
    addresses: string[];
    keyringType: string;
  }) => {
    if (addresses.length <= 0)
      throw new Error(t('background.error.generateCacheAliasNames'));
    const firstAddress = addresses[0];
    const keyrings = await this.getTypedAccounts(keyringType);
    const keyring = await keyringService.getKeyringForAccount(
      firstAddress,
      keyringType
    );
    if (!keyring) {
      const aliases: { address: string; alias: string }[] = [];
      for (let i = 0; i < addresses.length; i++) {
        const alias = generateAliasName({
          keyringType,
          keyringCount: keyrings.length,
          addressCount: i,
        });
        aliases.push({
          address: addresses[i],
          alias,
        });
      }
      aliases.forEach(({ address, alias }) => {
        contactBookService.updateCacheAlias({ address, name: alias });
      });
    } else {
      // TODO: add index property into eth-hd-keyring
    }
  };

  updateCacheAlias = contactBookService.updateCacheAlias;

  getCacheAlias = contactBookService.getCacheAlias;

  async generateAliasCacheForFreshMnemonic(
    keyringId: keyof typeof stashKeyrings,
    ids: number[]
  ) {
    const keyring = stashKeyrings[keyringId];
    if (!keyring) {
      throw new Error(
        'failed to generateAliasCacheForFreshMnemonic, no keyring found.'
      );
    }

    const importedAccounts = await (keyring as any).getAccounts();
    const addressIndexStart = importedAccounts.length ?? 0;

    const accounts = ids
      .sort((a, b) => a - b)
      .map((id, index) => {
        const address = keyring._addressFromIndex(id)[0];
        const alias = generateAliasName({
          keyringType: KEYRING_TYPE.HdKeyring,
          keyringCount: keyring.index,
          addressCount: addressIndexStart + index,
        });
        contactBookService.updateCacheAlias({
          address: address,
          name: alias,
        });
        return {
          address: address,
          id,
          alias,
        };
      });
    return accounts;
  }

  async generateAliasCacheForExistedMnemonic(
    mnemonic: string,
    addresses: string[]
  ) {
    const keyring = keyringService.keyrings.find((item) => {
      return item.type === KEYRING_CLASS.MNEMONIC && item.mnemonic === mnemonic;
    });
    if (!keyring) {
      throw new Error(
        'failed to generateAliasCacheForExistedMnemonic, no keyring found.'
      );
    }

    const importedAccounts = await (keyring as any).getAccounts();
    const adressIndexStart = importedAccounts.length;

    for (let i = 0; i < addresses.length; i++) {
      const alias = generateAliasName({
        keyringType: KEYRING_CLASS.MNEMONIC,
        keyringCount: keyring.index,
        addressCount: adressIndexStart + i,
      });

      contactBookService.updateCacheAlias({
        address: addresses[i],
        name: alias,
      });
    }
  }

  getInitAlianNameStatus = () => preferenceService.getInitAlianNameStatus();
  updateInitAlianNameStatus = () =>
    preferenceService.changeInitAlianNameStatus();
  getLastTimeGasSelection = (
    ...[chainId]: Parameters<typeof preferenceService.getLastTimeGasSelection>
  ) => {
    return preferenceService.getLastTimeGasSelection(chainId);
  };

  updateLastTimeGasSelection = (
    ...[chainId, gas]: Parameters<
      typeof preferenceService.updateLastTimeGasSelection
    >
  ) => {
    return preferenceService.updateLastTimeGasSelection(chainId, gas);
  };
  getIsFirstOpen = () => {
    return extensionUpdateService.shouldShowFirstNotice(
      preferenceService.getIsFirstOpen()
    );
  };
  getIsNewUser = () => {
    return preferenceService.getIsNewUser();
  };
  updateIsFirstOpen = () => {
    return preferenceService.updateIsFirstOpen();
  };
  listChainAssets = async (address: string) => {
    return await openapiService.listChainAssets(address);
  };

  /**
   * @deprecated use preferenceService.getCustomizedToken instead
   */
  getAddedToken = (address: string) => {
    const tokens = preferenceService.getCustomizedToken();
    return tokens.map((item) => {
      return `${item.chain}:${item.address}`;
    });
  };

  /**
   * @deprecated
   */
  updateAddedToken = (address: string, tokenList: string[]) => {
    return preferenceService.updateAddedToken(address, tokenList);
  };

  getCustomizedToken = preferenceService.getCustomizedToken;

  addCustomizedToken = preferenceService.addCustomizedToken;

  removeCustomizedToken = preferenceService.removeCustomizedToken;

  getBlockedToken = preferenceService.getBlockedToken;

  addBlockedToken = preferenceService.addBlockedToken;

  removeBlockedToken = preferenceService.removeBlockedToken;

  getRemovedTokens = removedTokensService.getRemovedTokens;

  isTokenRemoved = removedTokensService.isTokenRemoved;

  addRemovedToken = removedTokensService.addRemovedToken;

  removeRemovedToken = removedTokensService.removeRemovedToken;

  getCollectionStarred = preferenceService.getCollectionStarred;

  addCollectionStarred = preferenceService.addCollectionStarred;

  removeCollectionStarred = preferenceService.removeCollectionStarred;

  getNeedSwitchWalletCheck = preferenceService.getNeedSwitchWalletCheck;

  updateNeedSwitchWalletCheck = preferenceService.updateNeedSwitchWalletCheck;

  revoke = async ({ list }: { list: ApprovalSpenderItemToBeRevoked[] }) => {
    const queue = new PQueue({
      autoStart: true,
      concurrency: 1,
      timeout: undefined,
    });

    const abortRevoke = new AbortController();

    const revokeSummary = summarizeRevoke(list);

    const revokeList: (() => Promise<void>)[] = [
      ...Object.entries(revokeSummary.permit2Revokes).map(
        ([permit2Key, item]) => async () => {
          try {
            const { chainServerId, permit2ContractId } = decodePermit2GroupKey(
              permit2Key
            );
            if (!permit2ContractId) return;
            if (chainServerId !== item.chainServerId) {
              console.warn(`chainServerId ${chainServerId} not match`, item);
              return;
            }

            await this.lockdownPermit2({
              id: permit2ContractId,
              chainServerId: item.chainServerId,
              tokenSpenders: item.tokenSpenders,
            });
          } catch (error) {
            abortRevoke.abort();
            if (!appIsProd) console.error(error);
            console.error('batch revoke permit2 error', item);
          }
        }
      ),
      ...revokeSummary.generalRevokes.map((e) => async () => {
        try {
          if ('nftTokenId' in e) {
            await this.revokeNFTApprove(e);
          } else {
            await this.approveToken(e.chainServerId, e.id, e.spender, 0, {
              ga: {
                category: 'Security',
                source: 'tokenApproval',
              },
            });
          }
        } catch (error) {
          abortRevoke.abort();
          if (!appIsProd) console.error(error);
          console.error('revoke error', e);
        }
      }),
    ];

    const waitAbort = new Promise<void>((resolve) => {
      const onAbort = () => {
        queue.clear();
        resolve();

        abortRevoke.signal.removeEventListener('abort', onAbort);
      };
      abortRevoke.signal.addEventListener('abort', onAbort);
    });

    try {
      await Promise.race([queue.addAll(revokeList), waitAbort]);
    } catch (error) {
      console.log('revoke error', error);
    }
  };

  revokeEIP7702 = async ({ chainList }: { chainList: CHAINS_ENUM[] }) => {
    const queue = new PQueue({
      autoStart: true,
      concurrency: 1,
      timeout: undefined,
    });

    const abortRevoke = new AbortController();

    const account = await preferenceService.getCurrentAccount();
    if (!account) throw new Error(t('background.error.noCurrentAccount'));

    const revokeList: (() => Promise<void>)[] = chainList.map(
      (chain) => async () => {
        try {
          const chainId = findChain({
            enum: chain,
          })?.id;
          if (!chainId) throw new Error(t('background.error.invalidChainId'));

          const _nonce = await this.getRecommendNonce({
            from: account.address,
            chainId,
          });

          const nonce = fromHex(_nonce as `0x${string}`, 'number') + 1;

          const tx: any = {
            from: account.address,
            to: account.address,
            chainId: chainId,
            type: 4,
            nonce: _nonce,
          };
          await this.sendRequest({
            $ctx: {
              eip7702Revoke: true,
              eip7702RevokeAuthorization: [[chainId, zeroAddress, nonce]],
            },
            method: 'eth_sendTransaction',
            params: [tx],
          });
        } catch (error) {
          abortRevoke.abort();
          if (!appIsProd) console.error(error);
          console.error(`batch revoke ${chain} 7702 error`);
        }
      }
    );

    const waitAbort = new Promise<void>((resolve) => {
      const onAbort = () => {
        queue.clear();
        resolve();

        abortRevoke.signal.removeEventListener('abort', onAbort);
      };
      abortRevoke.signal.addEventListener('abort', onAbort);
    });

    try {
      await Promise.race([queue.addAll(revokeList), waitAbort]);
    } catch (error) {
      console.log('revoke error', error);
    }
  };

  revokeEIP7702V2 = async ({ chainList }: { chainList: CHAINS_ENUM[] }) => {
    const queue = new PQueue({
      autoStart: true,
      concurrency: 1,
      timeout: undefined,
    });

    const abortRevoke = new AbortController();

    const account = await preferenceService.getCurrentAccount();
    if (!account) throw new Error(t('background.error.noCurrentAccount'));

    const paramsList = await Promise.all(
      chainList.map(async (chain) => {
        try {
          const chainId = findChain({
            enum: chain,
          })?.id;
          if (!chainId) throw new Error(t('background.error.invalidChainId'));

          const _nonce = await this.getRecommendNonce({
            from: account.address,
            chainId,
          });

          const nonce = fromHex(_nonce as `0x${string}`, 'number') + 1;

          const tx: any = {
            from: account.address,
            to: account.address,
            chainId: chainId,
            type: 4,
            nonce: _nonce,
          };
          return {
            chain,
            data: {
              $ctx: {
                eip7702Revoke: true,
                eip7702RevokeAuthorization: [[chainId, zeroAddress, nonce]],
              },
              method: 'eth_sendTransaction',
              params: [tx],
            },
          };
        } catch (error) {
          console.error(error);
          return null;
        }
      })
    );

    const revokeList: (() => Promise<void>)[] = paramsList.map(
      (item) => async () => {
        try {
          if (!item) {
            throw new Error(t('background.error.invalidRevokeParams'));
          }

          await this.sendRequest(item.data);
        } catch (error) {
          abortRevoke.abort();
          if (!appIsProd) console.error(error);
          console.error(`batch revoke ${item?.chain} 7702 error`);
        }
      }
    );

    const waitAbort = new Promise<void>((resolve) => {
      const onAbort = () => {
        queue.clear();
        resolve();

        abortRevoke.signal.removeEventListener('abort', onAbort);
      };
      abortRevoke.signal.addEventListener('abort', onAbort);
    });

    try {
      await Promise.race([queue.addAll(revokeList), waitAbort]);
    } catch (error) {
      console.log('revoke error', error);
    }
  };

  getSecurityEngineRules = () => {
    return securityEngineService.getRules();
  };

  getSecurityEngineUserData = () => {
    return securityEngineService.getUserData();
  };

  executeSecurityEngine = (actionData: ContextActionData) => {
    return securityEngineService.execute(actionData);
  };

  updateUserData = (data: UserData) => {
    securityEngineService.updateUserData(data);
  };

  addContractWhitelist = (contract: ContractAddress) => {
    securityEngineService.removeContractBlacklistFromAllChains(contract);
    securityEngineService.addContractWhitelist(contract);
  };

  addContractBlacklist = (contract: ContractAddress) => {
    securityEngineService.removeContractWhitelist(contract);
    securityEngineService.addContractBlacklist(contract);
  };

  removeContractWhitelist = (contract: ContractAddress) => {
    securityEngineService.removeContractWhitelist(contract);
  };

  removeContractBlacklist = (contract: ContractAddress) => {
    securityEngineService.removeContractBlacklistFromAllChains(contract);
  };

  addAddressWhitelist = (address: string) => {
    securityEngineService.removeAddressBlacklist(address);
    securityEngineService.addAddressWhitelist(address);
  };

  addAddressBlacklist = (address: string) => {
    securityEngineService.removeAddressWhitelist(address);
    securityEngineService.addAddressBlacklist(address);
  };

  removeAddressWhitelist = (address: string) => {
    securityEngineService.removeAddressWhitelist(address);
  };

  removeAddressBlacklist = (address: string) => {
    securityEngineService.removeAddressBlacklist(address);
  };

  addOriginWhitelist = (origin: string) => {
    securityEngineService.removeOriginBlacklist(origin);
    securityEngineService.addOriginWhitelist(origin);
  };

  addOriginBlacklist = (origin: string) => {
    securityEngineService.removeOriginWhitelist(origin);
    securityEngineService.addOriginBlacklist(origin);
  };

  removeOriginWhitelist = (origin: string) => {
    securityEngineService.removeOriginWhitelist(origin);
  };

  removeOriginBlacklist = (origin: string) => {
    securityEngineService.removeOriginBlacklist(origin);
  };

  ruleEnableStatusChange = (id: string, value: boolean) => {
    if (value) {
      securityEngineService.enableRule(id);
    } else {
      securityEngineService.disableRule(id);
    }
  };

  initQRHardware = async (brand: string) => {
    let keyring;
    let stashKeyringId: number | null = null;
    const keyringType = KEYRING_CLASS.HARDWARE.KEYSTONE;
    try {
      keyring = this.#getKeyringByType(keyringType);
    } catch {
      const keystoneKeyring = keyringService.getKeyringClassForType(
        keyringType
      );
      keyring = new keystoneKeyring({
        bridge: await getKeyringBridge(keyringType),
      });
      stashKeyringId = this.addKeyringToStash(keyring);
    }

    await keyring.setCurrentBrand(brand);
    return stashKeyringId;
  };

  checkQRHardwareAllowImport = async (brand: string) => {
    try {
      const keyring = this.#getKeyringByType(KEYRING_CLASS.HARDWARE.KEYSTONE);

      if (!keyring) {
        return {
          allowed: true,
        };
      }

      return keyring.checkAllowImport(brand);
    } catch (e) {
      return {
        allowed: true,
      };
    }
  };

  coboSafeGetAccountAddress = async ({
    chainServerId,
    coboSafeAddress,
  }: {
    chainServerId: string;
    coboSafeAddress: string;
  }) => {
    const provider = await getWeb3Provider({
      chainServerId,
      account: {
        address: '0x0',
        type: 'coboSafe',
        brandName: 'cobo',
      },
    });
    const coboSafe = new CoboSafeAccount(coboSafeAddress, provider);
    return await coboSafe.getAddress();
  };

  coboSafeGetAllDelegates = async ({
    chainServerId,
    coboSafeAddress,
  }: {
    chainServerId: string;
    coboSafeAddress: string;
  }) => {
    const provider = await getWeb3Provider({ chainServerId });
    const coboSafe = new CoboSafeAccount(coboSafeAddress, provider);
    return await coboSafe.getAllDelegates();
  };

  coboSafeBuildTransaction = async ({
    tx,
    chainServerId,
    coboSafeAddress,
    account,
  }: {
    tx: Tx;
    chainServerId: string;
    coboSafeAddress: string;
    account;
  }): Promise<Tx> => {
    await preferenceService.saveCurrentCoboSafeAddress();
    await preferenceService.setCurrentAccount(account);
    const provider = await getWeb3Provider({ chainServerId, account });
    const coboSafe = new CoboSafeAccount(coboSafeAddress, provider);
    const res = await coboSafe.execRawTransaction(
      tx,
      account.address,
      chainServerId
    );
    return res as any;
  };

  coboSafeResetCurrentAccount = async () => {
    preferenceService.resetCurrentCoboSafeAddress();
  };

  coboSafeImport = async ({
    address,
    safeModuleAddress,
    networkId,
  }: {
    address: string;
    networkId: string;
    safeModuleAddress: string;
  }) => {
    let keyring: CoboArgusKeyring, isNewKey;
    const keyringType = KEYRING_CLASS.CoboArgus;
    try {
      keyring = this.#getKeyringByType(keyringType);
    } catch {
      const CoboArgusKeyring = keyringService.getKeyringClassForType(
        keyringType
      );
      keyring = new CoboArgusKeyring({});
      isNewKey = true;
    }

    keyring.setAccountToAdd(address);
    keyring.setAccountDetail(address, {
      address,
      safeModules: [
        {
          networkId,
          address: safeModuleAddress,
        },
      ],
    });
    await keyringService.addNewAccount(keyring);
    if (isNewKey) {
      await keyringService.addKeyring(keyring);
    }

    return this._setCurrentAccountFromKeyring(keyring, -1);
  };

  coboSafeGetAccountDetail = async (address: string) => {
    const keyring = this.#getKeyringByType(
      KEYRING_CLASS.CoboArgus
    ) as CoboArgusKeyring;
    if (!keyring) {
      return;
    }
    const detail = await keyring.getAccountDetail(address);
    const networkId = detail.safeModules[0].networkId;
    const safeModuleAddress = detail.safeModules[0].address;

    const provider = await getWeb3Provider({
      chainServerId: networkId,
    });
    const cobo = new CoboSafeAccount(address, provider);
    const isModuleEnabled = await cobo.checkIsModuleEnabled({
      safeAddress: address,
      coboSafeAddress: safeModuleAddress,
    });

    return {
      safeModuleAddress,
      networkId,
      address: detail.address,
      isModuleEnabled,
    };
  };

  updateNotificationWinProps = notificationService.updateNotificationWinProps;

  checkNeedDisplayBlockedRequestApproval =
    notificationService.checkNeedDisplayBlockedRequestApproval;

  checkNeedDisplayCancelAllApproval =
    notificationService.checkNeedDisplayCancelAllApproval;

  blockedDapp = () => {
    notificationService.blockedDapp();
    this.rejectAllApprovals();
  };

  walletConnectScanAccount = async () => {
    let keyring: WalletConnectKeyring, isNewKey;
    const keyringType = KEYRING_CLASS.WALLETCONNECT;
    try {
      keyring = this.#getKeyringByType(keyringType);
    } catch {
      const WalletConnect = keyringService.getKeyringClassForType(keyringType);
      keyring = new WalletConnect(GET_WALLETCONNECT_CONFIG());
      isNewKey = true;
    }

    if (isNewKey) {
      this.addKeyringToStash(keyring);
    }

    keyring.on('scanAccount', (payload) => {
      eventBus.emit(EVENTS.broadcastToUI, {
        method: EVENTS.WALLETCONNECT.SCAN_ACCOUNT,
        params: payload,
      });
    });

    return await keyring.scanAccount();
  };

  _currentCoinbaseStashId?: undefined | null | number;

  connectCoinbase = async () => {
    let keyring: CoinbaseKeyring, isNewKey;
    const keyringType = KEYRING_CLASS.Coinbase;
    const curStashId = this._currentCoinbaseStashId;
    try {
      if (curStashId !== null && curStashId !== undefined) {
        keyring = stashKeyrings[curStashId];
        isNewKey = false;
      } else {
        keyring = this.#getKeyringByType(keyringType);
      }
    } catch {
      const CoinbaseKeyring = keyringService.getKeyringClassForType(
        keyringType
      );
      keyring = new CoinbaseKeyring();
      isNewKey = true;
    }

    let stashId = curStashId;
    if (isNewKey) {
      stashId = this.addKeyringToStash(keyring);

      eventBus.addEventListener(
        EVENTS.WALLETCONNECT.INIT,
        ({ address, type }) => {
          if (type !== KEYRING_CLASS.Coinbase) {
            return;
          }
          const uri = keyring.connect({
            address,
          });

          eventBus.emit(EVENTS.broadcastToUI, {
            method: EVENTS.WALLETCONNECT.INITED,
            params: { uri },
          });
        }
      );

      keyring.on('message', (data) => {
        if (data.status === 'CHAIN_CHANGED') {
          eventBus.emit(EVENTS.broadcastToUI, {
            method: EVENTS.WALLETCONNECT.SESSION_ACCOUNT_CHANGED,
            params: {
              ...data,
              status: 'CONNECTED',
            },
          });
        } else {
          eventBus.emit(EVENTS.broadcastToUI, {
            method: EVENTS.WALLETCONNECT.SESSION_STATUS_CHANGED,
            params: data,
          });
          eventBus.emit(EVENTS.broadcastToUI, {
            method: EVENTS.WALLETCONNECT.SESSION_ACCOUNT_CHANGED,
            params: data,
          });
        }
      });
    }

    const uri = await keyring.connect();

    this._currentCoinbaseStashId = stashId;
    return { uri };
  };

  importCoinbase = async (address: string) => {
    let keyring: CoinbaseKeyring, isNewKey;
    const keyringType = KEYRING_CLASS.Coinbase;
    const stashId = this._currentCoinbaseStashId;
    try {
      keyring = this.#getKeyringByType(keyringType);
    } catch {
      if (stashId !== null && stashId !== undefined) {
        keyring = stashKeyrings[stashId];
      } else {
        const coinbaseKeyring = keyringService.getKeyringClassForType(
          keyringType
        );
        keyring = new coinbaseKeyring();
      }
      isNewKey = true;
    }

    keyring.setAccountToAdd(address);

    if (isNewKey) {
      await keyringService.addKeyring(keyring);
    }

    await keyringService.addNewAccount(keyring);
    return this._setCurrentAccountFromKeyring(keyring, -1);
  };

  /**
   * disable some functions when Rabby server is busy
   * disable approval management and transaction history when level is 1
   * disable total balance refresh and level 1 content when level is 2
   */
  getAPIConfig = cached(
    'getAPIConfig',
    async () => {
      interface IConfig {
        data: {
          level: number;
          authorized: {
            enable: boolean;
          };
          balance: {
            enable: boolean;
          };
          history: {
            enable: boolean;
          };
        };
      }
      try {
        const config = await fetch(
          'https://static.debank.com/rabby/config.json'
        );
        const { data } = (await config.json()) as IConfig;
        return data.level;
      } catch (e) {
        return 0;
      }
    },
    { timeout: 10000, maxSize: 0 }
  ).fn;

  rabbyPointVerifyAddress = async (params?: {
    code?: string;
    claimSnapshot?: boolean;
    claimNumber?: number;
    // text: string;
  }) => {
    const { code, claimSnapshot } = params || {};
    const account = await preferenceService.getCurrentAccount();
    if (!account) throw new Error(t('background.error.noCurrentAccount'));
    let claimText = '';
    let verifyText = '';

    if (claimSnapshot) {
      claimText = (
        await wallet.openapi.getRabbyClaimTextV2({
          id: account?.address,
          invite_code: code,
        })
      )?.text; //`${account?.address} Claims Rabby Points`;
    } else {
      verifyText = (
        await wallet.openapi.getRabbySignatureTextV2({
          id: account?.address,
        })
      )?.text; //`Rabby Wallet wants you to sign in with your address:\n${account?.address}`;
    }

    const msg = `0x${Buffer.from(
      claimSnapshot ? claimText : verifyText,
      'utf-8'
    ).toString('hex')}`;

    const signature = await this.sendRequest<string>({
      method: 'personal_sign',
      params: [msg, account.address],
    });

    this.setRabbyPointsSignature(account.address, signature);
    if (claimSnapshot) {
      try {
        await wallet.openapi.claimRabbyPointsSnapshotV2({
          id: account?.address,
          invite_code: code,
          signature,
        });
      } catch (error) {
        console.error(error);
      }
    } else {
      this.setPageStateCache({
        path: '/rabby-points',
        params: {},
        states: {},
      });
    }
    return signature;
  };

  private async executeGasAccountLogin(
    account: Account,
    options?: {
      closeWindowBeforeSign?: boolean;
    }
  ): Promise<{
    signature: string;
    success: boolean;
    result?: any;
  }> {
    const { closeWindowBeforeSign = true } = options || {};
    const { text: rawText } = await wallet.openapi.getGasAccountSignText(
      account.address
    );
    const text = assertGasAccountSignText(rawText, account.address);

    if (closeWindowBeforeSign) {
      eventBus.emit(EVENTS.broadcastToUI, {
        method: EVENTS.GAS_ACCOUNT.CLOSE_WINDOW,
      });
    }
    const signature = await this.sendRequest<string>(
      {
        method: 'personal_sign',
        params: [text, account.address],
      },
      {
        account,
      }
    );

    if (!signature) {
      return { signature: '', success: false };
    }

    const result = await pRetry(
      async () =>
        wallet.openapi.loginGasAccount({
          sig: signature,
          account_id: account.address,
        }),
      {
        retries: 2,
      }
    );
    return { signature, success: result?.success || false, result };
  }

  private ensureGasAccountSession = async (
    account: Account,
    options?: {
      closeWindowBeforeSign?: boolean;
    }
  ) => {
    const currentSession = this.getGasAccountSig();

    if (currentSession?.sig && currentSession?.accountId) {
      return {
        sig: currentSession.sig,
        accountId: currentSession.accountId,
      };
    }

    const { signature, success } = await this.executeGasAccountLogin(
      account,
      options
    );
    if (!success || !signature) {
      throw new Error('GasAccount login failed');
    }

    await this.handleGasAccountLoginSuccess(signature, account);

    const nextSession = this.getGasAccountSig();
    if (!nextSession?.sig || !nextSession?.accountId) {
      throw new Error('GasAccount login failed');
    }

    return {
      sig: nextSession.sig,
      accountId: nextSession.accountId,
    };
  };

  private reportGasAccountDirectDeposit = async ({
    account,
    chainServerId,
    amount,
    txHash,
    gasAccountSession,
  }: {
    account: Account;
    chainServerId: string;
    amount: number;
    txHash: string;
    gasAccountSession: {
      sig: string;
      accountId: string;
    };
  }) => {
    const chain = findChainByServerID(chainServerId);
    if (!chain) {
      throw new Error('Invalid chain');
    }

    const usedNonce = await this.getNonceByChain(account.address, chain.id);
    if (usedNonce === null || usedNonce === undefined || usedNonce <= 0) {
      throw new Error('GasAccount top up nonce missing');
    }

    await openapiService.rechargeGasAccount({
      sig: gasAccountSession.sig,
      account_id: gasAccountSession.accountId,
      tx_id: txHash,
      chain_id: chainServerId,
      amount,
      user_addr: account.address,
      nonce: usedNonce - 1,
    });
  };

  signGasAccount = async (account: Account, isClaimGift: boolean = false) => {
    const { signature, success } = await this.executeGasAccountLogin(account);
    if (!success || !signature) {
      return '';
    }

    await this.handleGasAccountLoginSuccess(signature, account);
    if (isClaimGift) {
      await this.claimGasAccountGift(account.address);
    }
    this.markGiftAsClaimed();
    return signature;
  };

  submitGasAccountDepositTxs = async ({
    account,
    txs,
    amount,
    chainServerId,
    depositType,
    tokenId,
    tokenAmount,
    scene = 'recharge',
  }: {
    account: Account;
    txs: Tx[];
    amount: number;
    chainServerId: string;
    depositType: 'direct' | 'bridge';
    tokenId?: string;
    tokenAmount?: number;
    scene?: 'in_tx_flow' | 'recharge';
  }) => {
    const gasAccountSession = await this.ensureGasAccountSession(account, {
      closeWindowBeforeSign: false,
    });

    if (depositType === 'direct') {
      if (txs.length !== 1) {
        throw new Error('GasAccount direct deposit expects a single tx');
      }
    }

    const hashes: string[] = [];

    for (const tx of txs) {
      const hash = await this.sendRequest<string>(
        {
          method: 'eth_sendTransaction',
          params: [tx],
          $ctx: {
            ga: {
              category: 'GasAccount',
              action: 'deposit',
            },
          },
        },
        {
          account,
        }
      );
      hashes.push(hash);
    }

    if (depositType === 'bridge') {
      const bridgeHash = hashes[hashes.length - 1];
      if (!bridgeHash) {
        throw new Error('GasAccount bridge tx missing');
      }
      if (!tokenId) {
        throw new Error('GasAccount bridge token missing');
      }
      if (typeof tokenAmount !== 'number' || Number.isNaN(tokenAmount)) {
        throw new Error('GasAccount bridge token amount missing');
      }

      await openapiService.createGasAccountBridgeRecharge({
        sig: gasAccountSession.sig,
        gas_account_id: gasAccountSession.accountId,
        user_addr: account.address,
        from_chain_id: chainServerId,
        from_token_id: tokenId,
        from_token_amount: tokenAmount,
        from_usd_value: amount,
        tx_id: bridgeHash,
        scene,
      });
    }

    if (depositType === 'direct') {
      const directHash = hashes[0];
      if (!directHash) {
        throw new Error('GasAccount direct tx missing');
      }

      await this.reportGasAccountDirectDeposit({
        account,
        chainServerId,
        amount,
        txHash: directHash,
        gasAccountSession,
      });
    }

    return hashes;
  };

  addCustomTestnet = customTestnetService.add;
  addCustomTestnetFromApproval = addCustomTestnetFromApproval;
  updateCustomTestnet = customTestnetService.update;
  removeCustomTestnet = (chainId: number) => {
    const chain = findChain({
      id: chainId,
    });
    if (chain?.enum) {
      RPCService.removeCustomRPC(chain.enum);
    }
    customTestnetService.remove(chainId);
    syncChainService.disconnectSitesWithUnsupportedChain();
  };
  getCustomTestnetList = customTestnetService.getList;

  getCustomTestnetNonce = async ({
    address,
    chainId,
  }: {
    address: string;
    chainId: number;
  }) => {
    const count = await customTestnetService.getTransactionCount({
      address,
      chainId,
      blockTag: 'latest',
    });
    const localNonce = (await wallet.getNonceByChain(address, chainId)) || 0;
    return BigNumber.max(count, localNonce).toNumber();
  };

  estimateCustomTestnetGas = customTestnetService.estimateGas;

  getCustomTestnetGasPrice = customTestnetService.getGasPrice;

  getCustomBlockGasLimit = customTestnetService.getBlockGasLimit;

  getCustomTestnetGasMarket = customTestnetService.getGasMarket;

  getCustomTestnetToken = customTestnetService.getToken;
  removeCustomTestnetToken = customTestnetService.removeToken;
  addCustomTestnetToken = customTestnetService.addToken;
  getCustomTestnetTokenList = customTestnetService.getTokenList;
  hasCustomTestnetTokens = customTestnetService.hasCustomTokens;
  isAddedCustomTestnetToken = customTestnetService.hasToken;
  getCustomTestnetTx = customTestnetService.getTx;
  getCustomTestnetTxReceipt = customTestnetService.getTransactionReceipt;
  getCustomTestnetLogos = customTestnetService.fetchLogos;
  // getCustomTestnetTokenListWithBalance = customTestnetService.getTokenListWithBalance;

  getUsedCustomTestnetChainList = async () => {
    const ids = new Set<number>();
    Object.values(transactionHistoryService.store.transactions).forEach(
      (item) => {
        Object.values(item).forEach((txGroup) => {
          ids.add(txGroup.chainId);
        });
      }
    );
    const chainList = Array.from(ids).filter(
      (id) =>
        !findChain({
          id,
        })
    );
    const res = await openapiService.getChainListByIds({
      ids: chainList.join(','),
    });
    return res;
  };

  parseCustomNetworkTx = customTestnetService.parseTx;

  hasPrivateKeyInWallet = async (address: string) => {
    let pk: any = null;
    try {
      pk = await keyringService.getKeyringForAccount(
        address,
        KEYRING_TYPE.SimpleKeyring
      );
    } catch (e) {
      // just ignore the error
    }
    let mnemonic: any = null;
    try {
      mnemonic = await keyringService.getKeyringForAccount(
        address,
        KEYRING_TYPE.HdKeyring
      );
    } catch (e) {
      // just ignore the error
    }
    if (!pk && !mnemonic) return false;
    return pk?.type || mnemonic?.type;
  };

  syncMainnetChainList = syncChainService.syncMainnetChainList;

  tryUnlock = async () => {
    await keyringService.tryUnlock();
    this.syncPopupIcon();
    return this.isUnlocked();
  };

  syncPopupIcon = () => {
    if (!this.isBooted()) {
      setPopupIcon('default');
    } else if (this.isUnlocked()) {
      const hasOtherProvider = preferenceService.getHasOtherProvider();
      const isDefaultWallet = preferenceService.getIsDefaultWallet();
      if (!hasOtherProvider) {
        setPopupIcon('default');
      } else {
        setPopupIcon(isDefaultWallet ? 'rabby' : 'metamask');
      }
    } else {
      setPopupIcon('locked');
    }
  };
  setIsHideEcologyNoticeDict = preferenceService.setIsHideEcologyNoticeDict;

  getRecommendGas = getRecommendGas;
  getRecommendNonce = getRecommendNonce;
  ethSendTransaction = async (
    ...args: Parameters<typeof providerController.ethSendTransaction>
  ) => {
    try {
      const res = await providerController.ethSendTransaction(...args);
      return res;
    } catch (e) {
      const signingTxId = args?.[0]?.approvalRes?.signingTxId;
      if (signingTxId != null) {
        this.removeSigningTx(signingTxId);
      }

      throw e;
    }
  };
  ethPersonalSign = async (
    ...args: Parameters<typeof providerController.personalSign>
  ) => {
    return providerController.personalSign(...args);
  };

  ethSignTypedDataV4 = async (
    ...args: Parameters<typeof providerController.ethSignTypedDataV4>
  ) => {
    return providerController.ethSignTypedDataV4(...args);
  };

  tryOpenOrActiveUserGuide = async () => {
    if (this.isBooted()) {
      return false;
    }
    await userGuideService.activeUserGuide();
    return true;
  };

  uninstalledSyncStatus = uninstalledService.syncStatus;

  gasMarketV2 = loadGasMarketV2;

  changeDappProvider = ({
    origin,
    name,
    icon,
    rdns,
  }: {
    origin: string;
    name: string;
    icon: string;
    rdns: string;
  }) => {
    const site = permissionService.getSite(origin);
    if (site) {
      permissionService.setSite({
        ...site,
        rdns,
        isConnected: false,
      });
    } else {
      permissionService.setSite({
        origin,
        name,
        icon,
        chain: CHAINS_ENUM.ETH,
        isSigned: false,
        isConnected: false,
        isTop: false,
        rdns,
      });
    }
    sessionService.broadcastEvent(
      'rabby:providerChanged',
      {
        rdns,
      },
      origin,
      true
    );
  };
  savedUnencryptedKeyringData = async () =>
    keyringService.savedUnencryptedKeyringData();

  hasEncryptedKeyringData = async () =>
    keyringService.hasEncryptedKeyringData();

  hasUnencryptedKeyringData = async () =>
    keyringService.hasUnencryptedKeyringData();

  resetPassword = async (password: string) => {
    await keyringService.resetPassword(password);
    // Not LOCK_WALLET: that event also drives `useAutoLock`, which would
    // redirect the Forgot Password page to /unlock before it can render its
    // next step. Other pages still re-gate off the refreshed status.
    eventBus.emit(EVENTS.broadcastToUI, {
      method: EVENTS.WALLET_STATUS_CHANGED,
    });
  };

  resetBooted = async () => {
    await keyringService.resetBooted();
    // This clears `booted` without locking, so the correct destination for
    // other open pages is /welcome -- which PrivateRoute resolves once the
    // status refreshes, unlike LOCK_WALLET's hardcoded /unlock.
    eventBus.emit(EVENTS.broadcastToUI, {
      method: EVENTS.WALLET_STATUS_CHANGED,
    });
  };

  getUnencryptedKeyringTypes = async () =>
    keyringService.getUnencryptedKeyringTypes();

  getSyncDataString = async (filteredAccounts: Account[]) => {
    const { vault, accounts } = await keyringService.getSyncVault(
      filteredAccounts
    );
    const whitelist = await this.getWhitelist();
    const highligtedAddresses = await this.getHighlightedAddresses();
    const alianNames = await this.getAllAlianName();

    const filteredWhitelist = whitelist.filter((item) => {
      return accounts.some((account) => isSameAddress(account, item));
    });
    const filteredHighligtedAddresses = highligtedAddresses.filter((item) => {
      return accounts.some((account) => isSameAddress(account, item.address));
    });
    const filteredAlianNames = alianNames.filter((item) => {
      return accounts.some(
        (account) => item.address && isSameAddress(account, item.address)
      );
    });

    return JSON.stringify({
      vault: JSON.parse(vault),
      whitelist: filteredWhitelist,
      highligtedAddresses: filteredHighligtedAddresses,
      alianNames: filteredAlianNames,
    });
  };

  setRateGuideLastExposure: typeof preferenceService.setRateGuideLastExposure = async (
    ...args
  ) => {
    return preferenceService.setRateGuideLastExposure(...args);
  };

  /**
   * 领取gift奖励
   * @param address 地址
   * @returns 是否成功领取
   */
  claimGasAccountGift = async (address: string): Promise<boolean> => {
    try {
      // 获取gas account的签名信息
      const { sig, accountId } = this.getGasAccountSig();
      if (!sig || !accountId) {
        console.error('Gas account not logged in, cannot claim gift');
        return false;
      }

      // 调用API领取gift
      const result = await this.openapi.claimGasAccountGift({
        sig,
        id: accountId,
      });
      if (result.success) {
        // 标记为已领取
        this.markGiftAsClaimed();
        this.setHasAnyAccountClaimedGift(true);
        return true;
      } else {
        console.error('API returned success: false for gift claim');
        return false;
      }
    } catch (error) {
      console.error('Failed to claim gas account gift:', error);
      return false;
    }
  };

  /**
   * 标记地址已领取gift（内部使用）
   */
  markGiftAsClaimed = () => {
    gasAccountService.markGiftAsClaimed();
  };

  /**
   * 获取全局标记：是否有任何账号已经领取过gift
   * @returns 是否有任何账号已经领取过gift
   */
  getHasAnyAccountClaimedGift = () => {
    return gasAccountService.getHasAnyAccountClaimedGift();
  };

  /**
   * 设置全局标记：是否有任何账号已经领取过gift
   * @param hasClaimed 是否有任何账号已经领取过gift
   */
  setHasAnyAccountClaimedGift = (hasClaimed: boolean) => {
    gasAccountService.setHasAnyAccountClaimedGift(hasClaimed);
  };

  createPerpsAgentWallet = async (masterWallet: string) => {
    return perpsService.createAgentWallet(masterWallet);
  };
  setPerpsCurrentAccount = perpsService.setCurrentAccount;
  switchDesktopPerpsAccount = (account: Account) => {
    eventBus.emit(EVENTS.broadcastToUI, {
      method: EVENTS.DESKTOP.SWITCH_PERPS_ACCOUNT,
      params: account,
    });
  };
  getPerpsCurrentAccount = perpsService.getCurrentAccount;

  getPerpsHomeBalance = perpsHomeBalanceDbService.get;

  setPerpsHomeBalance = async (
    account: PerpsHomeAccount,
    amount: PerpsHomeAmount
  ) => {
    if (!canCachePerpsHomeBalance(account)) return;
    // A popup can finish refreshing after another window removed this account.
    try {
      await keyringService.getKeyringForAccount(account.address, account.type);
    } catch {
      return;
    }
    await perpsHomeBalanceDbService.put(account, amount);
  };
  getPerpsLastUsedAccount = perpsService.getLastUsedAccount;
  getAgentWalletPreference = async (masterWallet: string) => {
    return perpsService.getAgentWalletPreference(masterWallet);
  };
  getPerpsFavoritedCoins = perpsService.getPerpsFavoritedCoins;
  setPerpsFavoritedCoins = perpsService.setPerpsFavoritedCoins;
  getPerpsMarginModePreferences = perpsService.getPerpsMarginModePreferences;
  setPerpsMarginModePreference = perpsService.setPerpsMarginModePreference;
  getPerpsTpslModePreferences = perpsService.getTpslModePreferences;
  setPerpsTpslModePreference = perpsService.setTpslModePreference;
  getPerpsTpslIntroShown = perpsService.getTpslIntroShown;
  setPerpsTpslIntroShown = perpsService.setTpslIntroShown;
  setPerpsSelectedCoin = perpsService.setSelectedCoin;
  getPerpsSelectedCoin = perpsService.getSelectedCoin;
  getMarketSlippage = perpsService.getMarketSlippage;
  setMarketSlippage = perpsService.setMarketSlippage;
  getSoundEnabled = perpsService.getSoundEnabled;
  setSoundEnabled = perpsService.setSoundEnabled;
  getSkipMarketCloseConfirm = perpsService.getSkipMarketCloseConfirm;
  setSkipMarketCloseConfirm = perpsService.setSkipMarketCloseConfirm;
  getPerpsOrderConfirmations = perpsService.getOrderConfirmations;
  setPerpsOrderConfirmation = perpsService.setOrderConfirmation;
  getPerpsShowPopularTradings = perpsService.getShowPopularTradings;
  setPerpsShowPopularTradings = perpsService.setShowPopularTradings;
  getPerpsIsNeedSetDarkTheme = perpsService.getIsNeedSetDarkTheme;
  updatePerpsAgentWalletPreference = perpsService.updateAgentWalletPreference;
  setSendApproveAfterDeposit = perpsService.setSendApproveAfterDeposit;
  getSendApproveAfterDeposit = async (masterAddress: string) => {
    return perpsService.getSendApproveAfterDeposit(masterAddress);
  };
  getPerpsQuoteUnit = perpsService.getQuoteUnit;
  setPerpsQuoteUnit = perpsService.setQuoteUnit;
  getPerpsCandleInterval = perpsService.getCandleInterval;
  setPerpsCandleInterval = perpsService.setCandleInterval;
  setHasDoneNewUserProcess = perpsService.setHasDoneNewUserProcess;
  getHasDoneNewUserProcess = perpsService.getHasDoneNewUserProcess;
  setHasDismissedNewUserGuideV2 = perpsService.setHasDismissedNewUserGuideV2;
  getHasDismissedNewUserGuideV2 = perpsService.getHasDismissedNewUserGuideV2;
  getPerpsAgentWallet = async (masterWallet: string) => {
    return perpsService.getAgentWallet(masterWallet);
  };
  getOrCreatePerpsAgentWallet = async (masterWallet: string) => {
    const res = await perpsService.getAgentWallet(masterWallet);
    if (!res) {
      const resp = await this.createPerpsAgentWallet(masterWallet);
      return {
        vault: resp.vault,
        agentAddress: resp.agentAddress,
        isCreate: true,
      };
    } else {
      return {
        vault: res.vault,
        agentAddress: res.preference.agentAddress,
        isCreate: false,
      };
    }
  };
  getPerpsInviteConfig = perpsService.getInviteConfig;
  setPerpsInviteConfig = perpsService.setInviteConfig;

  /* Perps float widget RPC */
  getPerpsWidgetEnabled = () => preferenceService.getPerpsWidgetEnabled();
  setPerpsWidgetEnabled = (v: boolean) =>
    preferenceService.setPerpsWidgetEnabled(v);
  getPerpsWidgetGuideShown = () => preferenceService.getPerpsWidgetGuideShown();
  setPerpsWidgetGuideShown = (v: boolean) =>
    preferenceService.setPerpsWidgetGuideShown(v);
  getPerpsWidgetBlockedHosts = () =>
    preferenceService.getPerpsWidgetBlockedHosts();
  setPerpsWidgetBlockedHosts = (hosts: string[]) =>
    preferenceService.setPerpsWidgetBlockedHosts(hosts);
  getPerpsWidgetBallPosition = () =>
    preferenceService.getPerpsWidgetBallPosition();
  setPerpsWidgetBallPosition = (pos: { x: number; y: number } | null) =>
    preferenceService.setPerpsWidgetBallPosition(pos);
  /**
   * Widget address → portfolio. The widget tracks the perps account, which can
   * differ from the wallet's current account, so switch first — otherwise the
   * portfolio would open on an unrelated address.
   * Takes no params on purpose: it's reachable from content scripts, so the
   * target address must come from trusted state, never from the caller.
   */
  openPerpsWidgetProfile = async () => {
    try {
      const perpsAccount = await perpsService.getCurrentAccount();
      const current = preferenceService.getCurrentAccount();
      if (
        perpsAccount?.address &&
        (current?.address?.toLowerCase() !==
          perpsAccount.address.toLowerCase() ||
          current?.type !== perpsAccount.type ||
          current?.brandName !== perpsAccount.brandName)
      ) {
        this.changeAccount({
          address: perpsAccount.address,
          type: perpsAccount.type,
          brandName: perpsAccount.brandName,
        });
      }
    } catch (e) {
      // Still open the portfolio on the account already selected.
      console.warn('[perps-widget] switch account failed', e);
    }
    return this.openInDesktop('/desktop/profile');
  };

  signPerpsSendSetReferrer = async ({
    address,
    typedData,
    nonce,
    action,
  }: {
    address: string;
    typedData: Record<string, any>;
    action: Record<string, any>;
    nonce: number;
  }) => {
    const signature = await wallet.sendRequest<string>({
      method: 'eth_signTypedData_v4',
      params: [address, JSON.stringify(typedData)],
    });
    if (!signature) {
      throw new Error('User rejected signing');
    }
    const sdk = getPerpsSDK();
    sdk.initAccount(address);
    return sdk.exchange?.sendSetReferrer({
      action: action,
      nonce: nonce,
      signature: signature,
    });
  };

  signTextCreateHistory = (
    params: Parameters<typeof signTextHistoryService.createHistory>[0]
  ) => {
    signTextHistoryService.createHistory(params);
  };

  emitEvent = (method: string, params?: any) => {
    eventBus.emit(EVENTS.broadcastToUI, {
      method: method,
      params,
    });
  };

  getPendingExtensionVersion = extensionUpdateService.getPendingVersion;
  requestExtensionUpdateCheck = extensionUpdateService.requestUpdateCheck;
  reloadExtensionForUpdate = extensionUpdateService.reloadForUpdate;

  getScreenshotFeedbacks = feedbackService.getScreenshotFeedbacks;
  onScreenshotFeedbackSubmitted = feedbackService.onScreenshotFeedbackSubmitted;
  removeScreenshotFeedback = feedbackService.removeScreenshotFeedback;
  clearScreenshotFeedbacks = feedbackService.clearScreenshotFeedbacks;
  /**
   * Initial state of the "share my addresses" checkbox in screenshot
   * feedback: ticked by default, but unticked when the user has turned off
   * "Help improve Rabby" (userDataTrackingOptOut) or unticked it before.
   */
  getScreenshotShareAddress = () =>
    !preferenceService.getUserDataTrackingOptOut() &&
    feedbackService.getScreenshotShareAddress();
  setScreenshotShareAddress = feedbackService.setScreenshotShareAddress;
  setScreenshotContextMenuVisible =
    feedbackService.setScreenshotContextMenuVisible;

  getScreenshotFeedbackExtra = async ({
    pageInfo: rawPageInfo,
    includeAddress,
  }: Pick<
    PostUserFeedbackParams,
    'pageInfo' | 'includeAddress'
  >): Promise<ScreenshotFeedbackExtra> => {
    const shouldIncludeAddress = includeAddress === true;
    const pageInfo = shouldIncludeAddress
      ? rawPageInfo
      : maskScreenshotFeedbackPageInfoAddresses(rawPageInfo);
    const version = process.env.release || '0';
    const manifest = Browser.runtime.getManifest();
    const manifestVersion = manifest.version || version;
    const deviceInfo = getScreenshotFeedbackDeviceInfo(pageInfo);
    const extra: ScreenshotFeedbackExtra = {
      // source: 'extension_screenshot',
      currentScreen: pageInfo?.routePath || pageInfo?.pageUrl,
      pageInfo,
      appVersionText: version,
      appVersion: version,
      appBuildNumber: manifestVersion,
      appBuildRevision: process.env.RABBY_BUILD_GIT_HASH || '',
      applicationId: Browser.runtime.id,
      extensionVersion: manifestVersion,
      extensionName: manifest.name,
      // totalBalanceText,
      systemName: deviceInfo.systemName,
      systemVersion: deviceInfo.systemVersion,
      deviceModel: deviceInfo.deviceModel,
      manufacturer: deviceInfo.manufacturer,
      userAgent:
        pageInfo?.userAgent ||
        (typeof navigator !== 'undefined' ? navigator.userAgent : undefined),
      language:
        pageInfo?.language ||
        (typeof navigator !== 'undefined' ? navigator.language : undefined),
      platform:
        pageInfo?.platform ||
        (typeof navigator !== 'undefined' ? navigator.platform : undefined),
    };

    if (shouldIncludeAddress) {
      try {
        const accounts = await keyringService.getAllVisibleAccountsArray();
        const importedAccounts = accounts.filter(
          (item) =>
            item.type !== KEYRING_TYPE.WatchAddressKeyring &&
            item.type !== KEYRING_TYPE.GnosisKeyring
        );

        extra.myFirstAddress = accounts[0]?.address;
        extra.myFirstImportedAddress = importedAccounts[0]?.address;
      } catch (error) {
        console.error(
          'Failed to get screenshot feedback accounts extra',
          error
        );
      }

      try {
        const currentAccount = preferenceService.getCurrentAccount();

        extra.myCurrentAddress = currentAccount?.address;
      } catch (error) {
        console.error(
          'Failed to get screenshot feedback current account extra',
          error
        );
      }

      try {
        const mySceneAddresses: Record<string, string> = {};
        const perpsAccount = await perpsService.getCurrentAccount();

        if (perpsAccount?.address) {
          mySceneAddresses.Perps = perpsAccount.address;
        }
        const gasAccount = gasAccountService.getGasAccountData() as GasAccountServiceStore;
        if (gasAccount?.account?.address) {
          mySceneAddresses.GasAccount = gasAccount?.account?.address;
        }
        extra.mySceneAddresses = mySceneAddresses;
      } catch (error) {
        console.error(
          'Failed to get screenshot feedback scene account extra',
          error
        );
      }
    }

    try {
      extra.themeMode = preferenceService.getThemeMode();
    } catch (error) {
      console.error('Failed to get screenshot feedback theme extra', error);
    }

    return extra;
  };

  postUserFeedback = async ({
    content,
    image,
    pageInfo,
    includeAddress,
  }: PostUserFeedbackParams) => {
    const extra = await this.getScreenshotFeedbackExtra({
      pageInfo,
      includeAddress,
    });

    return openapiService.postUserFeedback({
      content,
      image_url_list: image ? [image] : [],
      title: '',
      extra,
    });
  };

  checkIsApprovedForAll = async ({
    owner,
    operator,
    contractAddress,
    chainId,
  }: {
    owner: string;
    operator: string;
    contractAddress: string;
    chainId: number;
  }) => {
    const chain = findChain({ id: chainId });
    if (!chain) {
      throw new Error('wrong chain');
    }
    const encodedData = encodeFunctionData({
      abi: ERC721ABI,
      functionName: 'isApprovedForAll',
      args: [owner as `0x${string}`, operator as `0x${string}`],
    });
    const res = await this.requestETHRpc(
      {
        method: 'eth_call',
        params: [
          {
            data: encodedData,
            to: contractAddress,
          },
          'latest',
        ],
      },
      chain.serverId
    );

    const value = decodeFunctionResult({
      abi: ERC721ABI,
      functionName: 'isApprovedForAll',
      data: res,
    });

    return value;
  };

  buildSetApprovedForAllTx = async ({
    from,
    chainId,
    operator,
    contractAddress,
  }: {
    from: string;
    chainId: number;
    operator: string;
    contractAddress: string;
  }) => {
    const encodedData = encodeFunctionData({
      abi: ERC721ABI,
      functionName: 'setApprovalForAll',
      args: [operator as `0x${string}`, true],
    });

    return {
      from,
      chainId,
      data: encodedData,
      to: contractAddress,
    };
  };

  getSeaportCounter = async ({
    chainId,
    address,
  }: {
    chainId: number;
    address: string;
  }) => {
    const chain = findChain({ id: chainId });
    if (!chain) {
      throw new Error('wrong chain');
    }
    const data = encodeFunctionData({
      abi: SeaportABI,
      functionName: 'getCounter',
      args: [address as `0x${string}`],
    });

    const res = await this.requestETHRpc(
      {
        method: 'eth_call',
        params: [
          {
            data: data,
            to: CROSS_CHAIN_SEAPORT_V1_6_ADDRESS,
          },
          'latest',
        ],
      },
      chain.serverId
    );

    const value = decodeFunctionResult({
      abi: SeaportABI,
      functionName: 'getCounter',
      data: res,
    });
    return Number(value);
  };

  buildCancelNFTListTx = ({
    address,
    chainId,
    orders,
  }: {
    address: string;
    chainId: number;
    orders: OrderComponents[];
  }) => {
    try {
      const data = encodeFunctionData({
        abi: SeaportABI,
        functionName: 'cancel',
        args: [orders as any],
      });

      return {
        chainId,
        from: address,
        to: CROSS_CHAIN_SEAPORT_V1_6_ADDRESS,
        data,
      };
    } catch (e) {
      console.error(e);
      throw e;
    }
  };

  buildCreateListingTypedData = async (
    parmas: Parameters<typeof buildCreateListingTypedData>[0]
  ) => {
    const counter =
      parmas.counter ||
      (await this.getSeaportCounter({
        chainId: parmas.chainId,
        address: parmas.sellerAddress,
      }));
    return buildCreateListingTypedData({ ...parmas, counter });
  };

  buildAcceptNFTOfferTx = async ({
    address,
    chainId,
    order,
    collectionId,
    innerId,
    quantity = 1,
    isIncludeCreatorFee,
    feeBpsList,
  }: {
    address: string;
    chainId: number;
    collectionId: string;
    innerId: string;
    order: NonNullable<NFTDetail['best_offer_order']>;
    quantity?: number;
    isIncludeCreatorFee?: boolean;
    /** each fee item shown to the user and counted in the total, in bps */
    feeBpsList: number[];
  }) => {
    // Name of the Seaport function the backend picked, for failure reports
    let rawFunctionName: string | undefined;
    try {
      const chain = findChain({
        id: chainId,
      });
      if (!chain) {
        throw new Error('chain not found');
      }
      // Derive the minimum the user must receive from what the UI displayed,
      // before trusting any fulfillment data from the backend.
      const currency = getNFTTradingCurrency(chainId, 'offer');
      if (order.price.decimals !== currency.decimals) {
        throw new NFTOrderVerifyError(
          'unexpected offer price decimals',
          'currency'
        );
      }
      const orderNFTQuantity = order.protocol_data.parameters.consideration.find(
        (item) => isSameAddress(item.token, collectionId)
      )?.startAmount;
      if (!orderNFTQuantity || !(BigInt(orderNFTQuantity) > BigInt(0))) {
        throw new NFTOrderVerifyError('cannot resolve offer quantity');
      }
      if (!feeBpsList.every((bps) => Number.isInteger(bps) && bps >= 0)) {
        throw new NFTOrderVerifyError('invalid fee', 'amount');
      }
      const minReceiveAmount = calcMinReceiveAmount({
        gross:
          (BigInt(order.price.value) * BigInt(quantity)) /
          BigInt(orderNFTQuantity),
        feeBps: feeBpsList.reduce((sum, bps) => sum + bps, 0),
        // Seaport fractions are exact and OpenSea floors fees, so only an
        // optional creator fee rounded up can cost the seller, by at most
        // 1 wei per displayed fee item
        toleranceWei: BigInt(feeBpsList.length),
      });
      const res = await this.openapi.prepareAcceptNFTOffer({
        chain_id: chain?.serverId,
        order_hash: order.order_hash,
        fulfiller: address,
        collection_id: collectionId,
        inner_id: innerId,
        quantity,
        include_optional_creator_fees: isIncludeCreatorFee,
      });
      const fulfillmentData = res.data;
      const transaction = fulfillmentData.fulfillment_data.transaction;
      const inputData = transaction.input_data;
      const FULFILL_BASIC_ORDER_ALIAS = 'fulfillBasicOrder_efficient_6GL6yc';
      // Extract function name and build parameters array in correct order
      rawFunctionName = transaction.function.split('(')[0];
      const functionName =
        rawFunctionName === FULFILL_BASIC_ORDER_ALIAS
          ? 'fulfillBasicOrder'
          : rawFunctionName;
      let params: unknown[];

      // Order parameters based on the function being called
      if (
        functionName === 'fulfillAdvancedOrder' &&
        'advancedOrder' in inputData
      ) {
        params = [
          inputData.advancedOrder,
          inputData.criteriaResolvers || [],
          inputData.fulfillerConduitKey ||
            '0x0000000000000000000000000000000000000000000000000000000000000000',
          inputData.recipient,
        ];
      } else if (
        (functionName === 'fulfillBasicOrder' ||
          rawFunctionName === FULFILL_BASIC_ORDER_ALIAS) &&
        'basicOrderParameters' in inputData
      ) {
        params = [inputData.basicOrderParameters];
      } else if (functionName === 'fulfillOrder' && 'order' in inputData) {
        // fulfillOrder(order, fulfillerConduitKey): proceeds go to msg.sender
        params = [
          inputData.order,
          inputData.fulfillerConduitKey ||
            '0x0000000000000000000000000000000000000000000000000000000000000000',
        ];
      } else if (
        functionName === 'matchAdvancedOrders' &&
        'orders' in inputData
      ) {
        // OpenSea matches partial offers against an order built for the fulfiller
        const matchData = inputData as typeof inputData & {
          criteriaResolvers?: unknown[];
          fulfillments?: unknown[];
          recipient?: string;
        };
        params = [
          matchData.orders,
          matchData.criteriaResolvers || [],
          matchData.fulfillments || [],
          matchData.recipient || zeroAddress,
        ];
      } else {
        throw new NFTOrderVerifyError('unsupported function');
      }
      let encodedData: `0x${string}`;
      try {
        encodedData = encodeFunctionData({
          abi: SeaportABI,
          functionName: functionName as any,
          args: params as any,
        });
      } catch (e) {
        console.error(e);
        throw e;
      }
      const tx = {
        chainId,
        from: address,
        to: transaction.to,
        value: transaction.value,
        data: encodedData,
      };
      verifyAcceptOfferTx({
        tx,
        chainId,
        account: address,
        nft: { contract: collectionId, tokenId: innerId, quantity },
        offerer: order.protocol_data.parameters.offerer,
        minReceiveAmount,
      });
      return tx;
    } catch (e) {
      reportNFTOrderVerifyError(e, {
        flow: 'acceptOffer',
        chainId,
        functionName: rawFunctionName,
      });
      throw e;
    }
  };

  getRpcTxReceipt = transactionHistoryService.getRpcTxReceipt;

  resetPerpsStore = perpsService.resetStore;

  fetchRemoteConfig = async (): Promise<{
    switches?: {
      isPerpsInviteDisabled?: boolean;
      rabbySyncTour20260403?: boolean;
    };
  }> => {
    const url = appIsProd
      ? 'https://download.rabby.io/downloads/wallet-config/rabby-extension.json'
      : 'https://download.rabby.io/downloads/wallet-config-reg/rabby-extension.json';

    return http.get(url).then((res) => res.data);
  };
  updateDashboardPanelOrder = preferenceService.updateDashboardPanelOrder;
}

const wallet = new WalletController();
autoLockService.onAutoLock = async () => {
  await wallet.lockWallet();
};
// check if wallet needs to lock after sw re-active
autoLockService.syncAutoLockAt();

export default wallet;
