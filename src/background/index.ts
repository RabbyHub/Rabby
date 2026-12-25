import eventBus from '@/eventBus';
import migrateData from '@/migrations';
import { getOriginFromUrl, transformFunctionsToZero } from '@/utils';
import { appIsDev, isManifestV3 } from '@/utils/env';
import {
  Message,
  sendReadyMessageToTabs,
  setMessageErrorReporter,
} from '@/utils/message';
import { getSentryConfig } from '@/utils/sentry-config';
import Safe from '@rabby-wallet/gnosis-sdk';
import * as Sentry from '@sentry/browser';
import fetchAdapter from '@/services/openapi/fetchAdapter';
import { WalletController } from 'background/controller/wallet';
import {
  APPCHAIN_SYNC_SCENE,
  BALANCE_SYNC_SCENE,
  CACHE_VALID_DURATION,
  DEFI_SYNC_SCENE,
  NFT_SYNC_SCENE,
  TOKEN_SYNC_SCENE,
} from '@/db/constants';
import { syncDbService } from '@/db/services/syncDbService';
import { canCachePerpsHomeBalance } from '@/db/schema/perpsHomeBalance';
import { perpsHomeBalanceDbService } from '@/db/services/perpsHomeBalanceDbService';
import {
  EVENTS,
  EVENTS_IN_BG,
  INTERNAL_REQUEST_ORIGIN,
  IS_FIREFOX,
  KEYRING_TYPE,
} from 'consts';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { ethErrors } from 'eth-rpc-errors';
import { isNull, omit, pick } from 'lodash';
import 'reflect-metadata';
import browser from 'webextension-polyfill';
import BigNumber from 'bignumber.js';
import { providerController, walletController } from './controller';
import createSubscription from './controller/provider/subscriptionManager';
import { isTerminalWebsiteSender } from './service/terminalSigning/websiteGuard';
import getOwnMethod from './utils/getOwnMethod';
import {
  bridgeService,
  contactBookService,
  currencyService,
  gasAccountService,
  HDKeyRingLastAddAddrTimeService,
  keyringService,
  openapiService,
  pageStateCacheService,
  permissionService,
  preferenceService,
  removedTokensService,
  RPCService,
  securityEngineService,
  sessionService,
  signTextHistoryService,
  swapService,
  transactionBroadcastWatchService,
  transactionHistoryService,
  transactionWatchService,
  uninstalledService,
  whitelistService,
  OfflineChainsService,
  perpsService,
  transactionsService,
  feedbackService,
} from './service';
import { customTestnetService } from './service/customTestnet';
import { GasAccountServiceStore } from './service/gasAccount';
import { initializeOpenapiRuntime } from './service/openapi';
import { syncChainService } from './service/syncChain';
import { userGuideService } from './service/userGuide';
import perpsLive from './service/perpsLive';
import { PERPS_LIVE_PORT_NAME } from '@/utils/message/perpsLive';
import {
  BACKGROUND_READY_EVENT,
  BACKGROUND_READY_MESSAGE,
} from '@/utils/message/constants';

/** Controller methods the perps widget content-script may call via runtime.sendMessage */
const PERPS_WIDGET_RPC_ALLOWLIST = new Set<string>([
  'getPerpsWidgetEnabled',
  'setPerpsWidgetEnabled',
  'getPerpsWidgetBlockedHosts',
  'getPerpsWidgetBallPosition',
  'setPerpsWidgetBallPosition',
  'openInDesktop',
  'openPerpsWidgetProfile',
]);
import rpcCache from './utils/rpcCache';
import { reportMessageError } from './utils/messageErrorReporter';
import { storage } from './webapi';
import { metamaskModeService } from './service/metamaskModeService';
import { ga4 } from '@/utils/analytics/ga4';
import { ALARMS_SYNC_DEFAULT_RPC, ALARMS_USER_ENABLE } from './utils/alarms';
import { subscribeTxCompleted } from './subscriptions/rateGuidance';
import extensionUpdateService from './service/extensionUpdate';
import { createReadyGate, holdPortRequests } from './utils/readyGate';
import { findChain } from '@/utils/chain';
import { terminalSigningService } from './service/terminalSigning';
import { loadTerminalAllowlist } from './service/terminalSigning/allowlistStore';
import { attachTerminalSigningHistoryPersistence } from './service/terminalSigning/historyStore';
import { attachTerminalSigningSessionBridge } from './service/terminalSigning/sessionBridge';

// Register synchronously so update events can wake the MV3 service worker.
void extensionUpdateService.init().catch((error) => {
  console.error('[extensionUpdate] failed to initialize store', error);
});

BigNumber.config({ EXPONENTIAL_AT: [-20, 100] });

Safe.adapter = fetchAdapter as any;
Safe.openapiService = openapiService;

dayjs.extend(utc);

const { PortMessage } = Message;

const backgroundReadyGate = createReadyGate();

const terminalSessionDeps = {
  service: terminalSigningService,
  keyringService,
  preferenceService,
  eventBus,
  getSiteContext(origin: string) {
    // Rabby tracks networks per site. Never infer one from an unrelated tab.
    const site = permissionService.getWithoutUpdate(origin);
    if (!site?.isConnected || !site.chain) return;
    const chainId = findChain({ enum: site.chain })?.id;
    if (!chainId) return;
    return {
      chainId,
      account: preferenceService.store.isEnabledDappAccount
        ? site.account
        : undefined,
    };
  },
};

Sentry.init(getSentryConfig());

setMessageErrorReporter(reportMessageError);

async function restoreAppState() {
  await onInstall();
  const keyringState = await storage.get('keyringState');
  keyringService.loadStore(keyringState);
  keyringService.store.subscribe((value) => storage.set('keyringState', value));
  keyringService.sanitizeUnencryptedKeyringDataInStore();
  await initializeOpenapiRuntime();

  // Init keyring and openapi before migrations that depend on them.
  await migrateData();

  await customTestnetService.init();
  await permissionService.init();
  await preferenceService.init();
  await removedTokensService.init();
  await currencyService.init();
  await extensionUpdateService.init();
  await transactionWatchService.init();
  await transactionBroadcastWatchService.init();
  await pageStateCacheService.init();
  await transactionHistoryService.init();
  await contactBookService.init();
  await signTextHistoryService.init();
  await whitelistService.init();
  await swapService.init();
  await RPCService.init();
  await securityEngineService.init();
  // Rabby Points is retired; drop the per-address signatures older versions stored.
  if ((await storage.get('RabbyPoints')) !== undefined) {
    await storage.remove('RabbyPoints').catch((error) => {
      console.error('[restoreAppState] failed to remove RabbyPoints', error);
    });
  }
  await HDKeyRingLastAddAddrTimeService.init();
  await bridgeService.init();
  await gasAccountService.init();
  await uninstalledService.init();
  await metamaskModeService.init();
  await OfflineChainsService.init();
  await syncChainService.init();
  await perpsService.init();
  await transactionsService.init();
  await feedbackService.init();

  // WS is lazy — subscribes only after the first content-script port attaches
  perpsLive.boot();

  await walletController.tryUnlock();

  rpcCache.start();

  try {
    const config = await loadTerminalAllowlist();
    if (
      config.policyVersion > terminalSigningService.getAllowlist().policyVersion
    ) {
      terminalSigningService.updateAllowlist(config);
    }
  } catch {
    console.error('[terminalSigning] failed to load allowlist');
  }
  try {
    await attachTerminalSigningHistoryPersistence({
      service: terminalSigningService,
    });
  } catch {
    console.error('[terminalSigning] failed to restore signing history');
  }

  backgroundReadyGate.open();
  try {
    attachTerminalSigningSessionBridge(terminalSessionDeps);
  } catch {
    console.error('[terminalSigning] failed to attach session bridge');
  }
  eventBus.emit(BACKGROUND_READY_EVENT);

  syncChainService.roll();
  transactionWatchService.roll();
  transactionBroadcastWatchService.roll();
  walletController.syncMainnetChainList();

  // check if user has enabled the extension
  if (isManifestV3) {
    browser.alarms.create(ALARMS_USER_ENABLE, {
      when: Date.now(),
      periodInMinutes: 60,
    });
    browser.alarms.create(ALARMS_SYNC_DEFAULT_RPC, {
      when: Date.now(),
      periodInMinutes: 60,
    });
  } else {
    setInterval(() => {
      startEnableUser();
      RPCService.syncDefaultRPC();
    }, 1 * 60 * 60 * 1000);
  }

  if (!keyringService.isBooted()) {
    userGuideService.init();
  }

  eventBus.addEventListener(EVENTS_IN_BG.ON_TX_COMPLETED, ({ address }) => {
    if (!address) return;

    walletController.forceExpireInMemoryAddressBalance(address);
    walletController.forceExpireInMemoryNetCurve(address);
    syncDbService.setUpdatedAtIfExists({
      address,
      scene: TOKEN_SYNC_SCENE,
      updatedAt: Date.now() - CACHE_VALID_DURATION,
    });
    syncDbService.setUpdatedAtIfExists({
      address,
      scene: DEFI_SYNC_SCENE,
      updatedAt: Date.now() - CACHE_VALID_DURATION,
    });
    syncDbService.setUpdatedAtIfExists({
      address,
      scene: APPCHAIN_SYNC_SCENE,
      updatedAt: Date.now() - CACHE_VALID_DURATION,
    });
    syncDbService.setUpdatedAtIfExists({
      address,
      scene: BALANCE_SYNC_SCENE,
      updatedAt: Date.now() - CACHE_VALID_DURATION,
    });
    syncDbService.setUpdatedAtIfExists({
      address,
      scene: NFT_SYNC_SCENE,
      updatedAt: Date.now() - CACHE_VALID_DURATION,
    });
  });

  if (appIsDev) {
    globalThis._forceExpireBalanceAboutData = (address: string) => {
      eventBus.emit(EVENTS_IN_BG.ON_TX_COMPLETED, { address });
    };
  }
  await sendReadyMessageToTabs();
  subscribeTxCompleted({ preferenceService });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'getBackgroundReady') {
      sendResponse({
        data: {
          ready: true,
        },
      });
      return;
    }
    // Native chrome.runtime.onMessage requires explicit `sendResponse(...)` + `return true`
    // on async paths — returning a Promise would let Chrome close the channel immediately.
    if (message?.type === 'controller' && typeof message.method === 'string') {
      if (!PERPS_WIDGET_RPC_ALLOWLIST.has(message.method)) return;
      const params = Array.isArray(message.params) ? message.params : [];
      try {
        const res = (walletController as any)[message.method](...params);
        if (res && typeof (res as any).then === 'function') {
          Promise.resolve(res).then(
            (value) => sendResponse(value),
            (err) => {
              console.warn(
                '[perps-widget rpc] async error',
                message.method,
                err
              );
              sendResponse(undefined);
            }
          );
          return true;
        }
        sendResponse(res);
      } catch (err) {
        console.warn('[perps-widget rpc] sync error', message.method, err);
        sendResponse(undefined);
      }
    }
  });

  uninstalledService.setUninstalled();
}

restoreAppState().catch((e) => {
  // A throw here leaves `getBackgroundReady` unregistered, so every UI page
  // waits until its bootstrap timeout; held port requests are rejected.
  console.error('[restoreAppState] failed', e);
  Sentry.captureException(e, {
    tags: { bootstrap_stage: 'restoreAppState' },
  });
  backgroundReadyGate.fail(ethErrors.provider.disconnected());
});
{
  keyringService.on('unlock', () => {
    walletController.syncMainnetChainList();
    contactBookService.detectWhiteListCex();
    perpsService.unlockAgentWallets();
  });

  keyringService.on(
    'removedAccount',
    async (address: string, type: string, brand?: string) => {
      const removed = { address, type };
      if (canCachePerpsHomeBalance(removed)) {
        keyringService
          .getAllAdresses()
          .then((remaining) =>
            perpsHomeBalanceDbService.removeIfUnsupported(removed, remaining)
          )
          .catch(console.error);
      }
      await logoutGasAccountOnAddressRemoved(address, type, brand);
      if (type !== KEYRING_TYPE.WatchAddressKeyring) {
        const perpsAccount = await perpsService.getCurrentAccount();
        if (perpsAccount?.address === address && perpsAccount.type === type) {
          eventBus.emit(EVENTS.broadcastToUI, {
            method: EVENTS.PERPS.LOG_OUT,
          });
          perpsService.setCurrentAccount(null);
        }
      }
    }
  );
}

keyringService.on('resetPassword', async () => {
  preferenceService.clearBiometricUnlockStorage();
  const gasAccount = gasAccountService.getGasAccountData() as GasAccountServiceStore;

  if (
    gasAccount?.account?.type === KEYRING_TYPE.SimpleKeyring ||
    gasAccount?.account?.type === KEYRING_TYPE.HdKeyring
  ) {
    gasAccountService.setGasAccountSig();
    eventBus.emit(EVENTS.broadcastToUI, {
      method: EVENTS.GAS_ACCOUNT.LOG_OUT,
    });
  }
});

// for page provider
browser.runtime.onConnect.addListener((port) => {
  // perpsLive owns this port; bypass the generic page-provider routing below
  if (port.name === PERPS_LIVE_PORT_NAME) {
    // Fail-closed: only this extension's own content-scripts (which always run
    // in a tab) may subscribe to the live perps feed. Guards against a future
    // externally_connectable entry turning this into an open positions/PnL leak.
    if (port.sender?.id !== browser.runtime.id || !port.sender?.tab) {
      port.disconnect();
      return;
    }
    perpsLive.attachPort(port);
    return;
  }

  if (
    port.name === 'popup' ||
    port.name === 'notification' ||
    port.name === 'tab' ||
    port.name === 'desktop' ||
    port.name === 'terminal'
  ) {
    const ownUrl = browser.runtime.getURL('/'); // chrome-extension://<id>/
    const senderUrl = port.sender?.url ?? '';
    // content-script: sender.tab 存在 且 url 不是扩展自身页面
    const isContentScript = !!port.sender?.tab && !senderUrl.startsWith(ownUrl);

    if (port.sender?.id !== browser.runtime.id || isContentScript) {
      port.disconnect();
      return;
    }
    const pm = new PortMessage(port);
    // The port is accepted before the stores are restored; hold its requests
    // until they are, instead of letting them read an undefined store.
    pm.listen(
      holdPortRequests(backgroundReadyGate, port, (data: any) => {
        if (data?.type) {
          switch (data.type) {
            case 'broadcast':
              eventBus.emit(data.method, data.params);
              break;
            case 'openapi':
              if (walletController.openapi[data.method]) {
                return walletController.openapi[data.method].apply(
                  null,
                  data.params
                );
              }
              break;
            case 'fakeTestnetOpenapi':
              if (walletController.fakeTestnetOpenapi[data.method]) {
                return walletController.fakeTestnetOpenapi[data.method].apply(
                  null,
                  data.params
                );
              }
              break;
            case 'controller':
            default:
              if (data.method) {
                const controllerMethod = walletController[data.method];
                if (
                  controllerMethod === walletController.submitTerminalSwapTxs &&
                  (port.name !== 'terminal' ||
                    port.sender?.frameId !== 0 ||
                    senderUrl.split(/[?#]/)[0] !==
                      browser.runtime.getURL('terminal.html'))
                ) {
                  throw new Error(
                    'Terminal Swap requires the main terminal frame'
                  );
                }
                if (typeof controllerMethod !== 'function') {
                  throw new Error(
                    `Unknown wallet controller method: ${String(data.method)}`
                  );
                }
                const res = controllerMethod.call(null, ...data.params);
                if (!IS_FIREFOX) {
                  return res;
                }
                if (typeof res?.then === 'function') {
                  return res.then((x) => {
                    if (typeof x !== 'object' || isNull(x)) {
                      return x;
                    }
                    return transformFunctionsToZero(x);
                  });
                }
                if (typeof res !== 'object' || isNull(res)) {
                  return res;
                }
                return transformFunctionsToZero(res);
              }
          }
        }
      })
    );

    const boardcastCallback = (data: any) => {
      pm.send('message', {
        event: 'broadcast',
        data: {
          type: data.method,
          data: data.params,
        },
      });
    };

    let activated = false;
    const activateUIConnection = () => {
      eventBus.removeEventListener(
        BACKGROUND_READY_EVENT,
        activateUIConnection
      );
      activated = true;
      eventBus.addEventListener(EVENTS.broadcastToUI, boardcastCallback);
      if (port.name === 'popup') {
        preferenceService.setPopupOpen(true);
      }
      feedbackService.setScreenshotContextMenuVisible(true).catch(() => {
        // Reset the native menu for newly opened extension pages.
      });
      browser.runtime.sendMessage({ type: 'pageOpened' });
      pm.send('message', { event: BACKGROUND_READY_MESSAGE });
    };
    if (backgroundReadyGate.isOpen) {
      activateUIConnection();
    } else {
      eventBus.addEventListener(BACKGROUND_READY_EVENT, activateUIConnection);
    }

    port.onDisconnect.addListener(() => {
      eventBus.removeEventListener(
        BACKGROUND_READY_EVENT,
        activateUIConnection
      );
      if (!activated) return;
      if (port.name === 'popup') {
        preferenceService.setPopupOpen(false);
      }
      browser.runtime.sendMessage({ type: 'pageClosed' });
      eventBus.removeEventListener(EVENTS.broadcastToUI, boardcastCallback);
    });

    return;
  }

  if (!port.sender?.tab) {
    return;
  }

  const pm = new PortMessage(port);
  const subscriptionManager = createSubscription(origin);

  subscriptionManager.events.on('notification', (message) => {
    pm.send('message', {
      event: 'message',
      data: {
        type: message.method,
        data: message.params,
      },
    });
    pm.send('message', {
      event: 'data',
      data: message,
    });
  });

  pm.listen(async (_data) => {
    if (!backgroundReadyGate.isOpen) {
      throw ethErrors.provider.disconnected();
    }

    const sessionId = port.sender?.tab?.id;
    if (sessionId === undefined || !port.sender?.url) {
      return;
    }
    const origin = getOriginFromUrl(port.sender.url);
    const session = sessionService.getOrCreateSession(sessionId, origin);

    let data = _data;
    if (origin !== INTERNAL_REQUEST_ORIGIN) {
      if (data?.$ctx?.providers?.length) {
        data.$ctx = pick(data.$ctx, 'providers');
      } else {
        data = omit(data, '$ctx');
      }
    }

    const terminalCallerSurface = isTerminalWebsiteSender(
      port.sender,
      browser.runtime.getURL('terminal.html')
    )
      ? ('terminalWebsite' as const)
      : ('browserDapp' as const);

    const req = {
      data,
      session,
      origin,
      sourceFrameId: port.sender.frameId,
      terminalCallerSurface,
    };
    if (!session?.origin) {
      const tabInfo = await browser.tabs.get(sessionId);
      // prevent tabCheckin not triggered, re-fetch tab info when session have no info at all
      session?.setProp({
        origin,
        name: tabInfo.title || '',
        icon: tabInfo.favIconUrl || '',
      });
    }
    // for background push to respective page
    req.session!.setPortMessage(pm);

    const subscriptionMethod = getOwnMethod(
      subscriptionManager.methods,
      data?.method
    );
    if (
      subscriptionMethod &&
      permissionService.getConnectedSite(session!.origin)?.isConnected
    ) {
      return subscriptionMethod.call(null, req);
    }

    return providerController(req);
  });

  port.onDisconnect.addListener((port) => {
    subscriptionManager.destroy();
  });
});

declare global {
  interface Window {
    wallet: WalletController;
  }
}

function startEnableUser() {
  const time = preferenceService.getSendEnableTime();
  if (dayjs(time).utc().isSame(dayjs().utc(), 'day')) {
    return;
  }
  browser.action.getUserSettings().then((res) => {
    ga4.fireEvent(`User_Enable_${res.isOnToolbar ? 'Pin' : 'unPin'}`, {
      event_category: 'User Enable',
    });
  });
  preferenceService.updateSendEnableTime(Date.now());
}

// On first install, open a new tab with Rabby
async function onInstall() {
  const storeAlreadyExisted = await userGuideService.isStorageExisted();
  // If the store doesn't exist, then this is the first time running this script,
  // and is therefore an install
  if (!storeAlreadyExisted) {
    await userGuideService.openUserGuide();
  }
}

if (isManifestV3) {
  // An alarm can wake the worker before the stores are restored.
  browser.alarms.onAlarm.addListener((alarm) => {
    void Promise.resolve(
      backgroundReadyGate.run(() => {
        if (alarm.name === ALARMS_USER_ENABLE) {
          startEnableUser();
        }
        if (alarm.name === ALARMS_SYNC_DEFAULT_RPC) {
          RPCService.syncDefaultRPC();
        }
      })
    ).catch(() => undefined);
  });
}

export const logoutGasAccountOnAddressRemoved = async (
  address: string,
  type: string,
  brand?: string
) => {
  if (type === KEYRING_TYPE.WatchAddressKeyring) {
    return;
  }
  gasAccountService.handleRemovedAccount(address, type, brand);
};
