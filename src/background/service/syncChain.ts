import { getEthChain, toMainnetList } from '@/utils/chain';
import { isManifestV3 } from '@/utils/env';
import { CHAINS_ENUM } from 'consts';
import browser from 'webextension-polyfill';
import { ALARMS_SYNC_CHAINS } from '../utils/alarms';
import { setChainLists } from '../utils/chainLists';
import { http } from '../utils/http';
import { SupportedChain } from './openapi';
import { openapiService, permissionService, sessionService } from '.';
import { createPersistStore, patchPersistStore, withTimeout } from '../utils';
import dayjs from 'dayjs';
import { z } from 'zod';

const REQUEST_TIMEOUT = 30_000;

const supportedChainsSchema = z.object({
  // As the server sent it. Empty until the first sync: the bundled list, which
  // a new version can update, is in use until then.
  list: z.array(z.custom<SupportedChain>()).default(() => []),
  updatedAt: z.number().default(0),
});

type SupportedChainsStore = z.output<typeof supportedChainsSchema>;

class SyncChainService {
  timer: ReturnType<typeof setInterval> | null = null;
  store: SupportedChainsStore = supportedChainsSchema.parse({});
  private syncing?: Promise<void>;

  init = async () => {
    this.store = await createPersistStore<SupportedChainsStore>({
      name: 'supported_chains',
      template: supportedChainsSchema.parse({}),
      schema: supportedChainsSchema,
      // UI windows get the mapped list from `setChainLists`.
      broadcastKeys: [],
    });
    if (this.store.list.length) {
      setChainLists({ mainnetList: toMainnetList(this.store.list) });
    }
  };

  syncMainnetChainList = async (options?: { force?: boolean }) => {
    const { force = false } = options || {};
    if (
      dayjs().isBefore(dayjs(this.store.updatedAt).add(55, 'minute')) &&
      !force
    ) {
      return;
    }
    // Startup and unlock both ask, and often overlap.
    this.syncing ??= this.fetchMainnetChainList().finally(() => {
      this.syncing = undefined;
    });
    return this.syncing;
  };

  private fetchMainnetChainList = async () => {
    try {
      const list = await withTimeout(
        process.env.DEBUG
          ? openapiService.getSupportedChains()
          : http
              .get<SupportedChain[]>(
                'https://static.debank.com/supported_chains.json'
              )
              .then((res) => res.data),
        REQUEST_TIMEOUT
      );
      const mainnetList = toMainnetList(list);
      // ETH is the fallback chain everywhere, a list without it is broken
      if (!mainnetList.some((item) => item.enum === CHAINS_ENUM.ETH)) {
        throw new Error('invalid mainnet chain list');
      }
      patchPersistStore(this.store, { list, updatedAt: Date.now() });
      setChainLists({ mainnetList });
      this.disconnectSitesWithUnsupportedChain();
    } catch (e) {
      console.error('fetch chain list error: ', e);
    }
  };

  /**
   * Disconnect the dapps whose chain was removed from the chain list. They are
   * told directly, as the permission check already filters them out of
   * broadcasts.
   */
  disconnectSitesWithUnsupportedChain = () => {
    const ethChain = getEthChain();
    permissionService
      .resetSitesWithUnsupportedChain()
      .filter((site) => site.isConnected)
      .forEach((site) => {
        sessionService.broadcastEvent('accountsChanged', [], site.origin, true);
        sessionService.broadcastEvent(
          'chainChanged',
          {
            chain: ethChain.hex,
            networkVersion: ethChain.network,
          },
          site.origin,
          true
        );
      });
  };

  resetTimer = () => {
    const periodInMinutes = 60;
    if (this.timer) {
      clearInterval(this.timer);
    } else if (isManifestV3) {
      browser.alarms.clear(ALARMS_SYNC_CHAINS);
    }

    if (isManifestV3) {
      browser.alarms.create(ALARMS_SYNC_CHAINS, {
        delayInMinutes: periodInMinutes,
        periodInMinutes: periodInMinutes,
      });
      browser.alarms.onAlarm.addListener((alarm) => {
        if (alarm.name === ALARMS_SYNC_CHAINS) {
          this.syncMainnetChainList();
        }
      });
    } else {
      this.timer = setInterval(() => {
        this.syncMainnetChainList();
      }, periodInMinutes * 60 * 1000);
    }
  };
  roll = () => {
    this.resetTimer();
  };
}

export const syncChainService = new SyncChainService();
