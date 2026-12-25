import { playSound } from '@/ui/utils/sound';
import { isSameAddress, formatUsdValue } from '@/ui/utils';
import { terminalPerpsToast as toast } from './components/PerpsToast';
import { formatPerpsCoin } from './utils';
import { create } from 'zustand';
import BigNumber from 'bignumber.js';
import type {
  UserTwapHistory,
  UserTwapSliceFill,
  ClearinghouseState,
  FeeResponse,
  UserAbstractionResp,
  WsActiveAssetCtx,
  WsActiveAssetData,
  MarginSummary,
  SpotMeta,
  FFastAssetCtx,
  UserNonFundingLedgerUpdates,
} from '@rabby-wallet/hyperliquid-sdk';
import type {
  PerpTopTokenCategory,
  PerpTopTokenV3,
} from '@rabby-wallet/rabby-api/dist/types';
import {
  DEFAULT_PERPS_ORDER_CONFIRMATIONS,
  HYPE_EVM_BRIDGE_ADDRESS_MAP,
  PERPS_LIMIT_TIF_DEFAULT,
  PERPS_MAX_NTL_VALUE,
  PERPS_BUILD_FEE_RECEIVE_ADDRESS,
  PERPS_BUILD_FEE,
} from '@/constant/perps';
import type { PerpsOrderConfirmations } from '@/constant/perps';
import { COLLATERAL_TOKEN_TO_QUOTE } from '@/utils/perps/quoteAsset';
import type { WalletControllerType } from '@/ui/utils/WalletContext';
import type {
  Account,
  AccountHistoryItem,
  BboPrices,
  Fill,
  FundingHistoryItem,
  HistoricalOrder,
  LimitOrderType,
  MarginMode,
  MarketData,
  MarketDataMap,
  OpenOrder,
  PositionSize,
  SizeDisplayUnit,
  SpotState,
  TpSlConfig,
  TwapState,
} from './types';
import {
  calcPxDecimals,
  formatSpotState,
  getCoinDex,
  getErrorMessage,
} from './utils';
import {
  destroyTerminalBboSDK,
  destroyTerminalPerpsSDK,
  getTerminalPerpsSDK,
  applyTerminalPerpsSigner,
} from './sdk';

import { createDefaultTpSlConfig, OrderType } from './types';
const ORDER_KEY = 'rabby_perps_last_order_type';
const ADVANCED_KEY = 'perps_last_advanced_order_type';
const serialized = (type: OrderType) =>
  type.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
export function readOrderType(advanced = false): OrderType {
  const fallback = advanced ? OrderType.STOP_LIMIT : OrderType.LIMIT;
  try {
    const raw = localStorage.getItem(advanced ? ADVANCED_KEY : ORDER_KEY);
    return (
      Object.values(OrderType).find(
        (type) =>
          (!advanced || (type !== 'limit' && type !== 'market')) &&
          (type === raw || serialized(type) === raw)
      ) ?? fallback
    );
  } catch {
    return fallback;
  }
}
type DexStates = Record<string, ClearinghouseState>;
export function mergeClearinghouseStates(
  byDex: DexStates
): ClearinghouseState | undefined {
  const states = Object.values(byDex);
  if (!states.length) return undefined;
  const sum = (read: (state: ClearinghouseState) => string) =>
    states.reduce((n, s) => n.plus(read(s)), new BigNumber(0)).toFixed();
  const summary = (
    key: 'crossMarginSummary' | 'marginSummary'
  ): MarginSummary => ({
    accountValue: sum((s) => s[key].accountValue),
    totalMarginUsed: sum((s) => s[key].totalMarginUsed),
    totalNtlPos: sum((s) => s[key].totalNtlPos),
    totalRawUsd: sum((s) => s[key].totalRawUsd),
  });
  return {
    time: Math.max(...states.map((s) => s.time)),
    withdrawable: sum((s) => s.withdrawable),
    assetPositions: states.flatMap((s) => s.assetPositions),
    crossMaintenanceMarginUsed: sum((s) => s.crossMaintenanceMarginUsed),
    crossMarginSummary: summary('crossMarginSummary'),
    marginSummary: summary('marginSummary'),
  };
}

interface UserState {
  hasPermission: boolean;
  currentAccount?: Account;
  isLogin: boolean;
  needApproveAgent: boolean;
  needApproveBuilderFee: boolean;
  userAbstraction?: UserAbstractionResp;
  userAbstractionStatus: 'idle' | 'loading' | 'ready' | 'error';
  userFees?: FeeResponse;
  clearinghouseState?: ClearinghouseState;
  clearinghouseStateByDex: DexStates;
  spotState: SpotState;
  isSpotStateReady: boolean;
  openOrders: OpenOrder[];
  userFills: Fill[];
  userFunding: FundingHistoryItem[];
  historicalOrders: HistoricalOrder[];
  twapStates: TwapState[];
  twapHistory: UserTwapHistory[];
  twapSliceFills: UserTwapSliceFill[];
  localLoadingHistory: AccountHistoryItem[];
  userAccountHistory: AccountHistoryItem[];
}
interface FormState {
  clickedOrderBookPrice?: { price: string; seq: number };
  orderType: OrderType;
  positionSize: PositionSize;
  percentage: number;
  sizeDisplayUnit: SizeDisplayUnit;
  reduceOnly: boolean;
  tpslConfig: TpSlConfig;
  limitPrice: string;
  limitOrderType: LimitOrderType;
}
interface State extends UserState, FormState {
  isInitialized: boolean;
  error?: string;
  selectedCoin: string;
  marketData: MarketData[];
  marketDataMap: MarketDataMap;
  marketDataCategories: PerpTopTokenCategory[];
  spotMeta: SpotMeta | null;
  spotAssetCtxs: Record<string, FFastAssetCtx>;
  dexList: string[];
  wsActiveAssetCtx?: WsActiveAssetCtx;
  wsActiveAssetData?: WsActiveAssetData;
  selectedTokenDetail?: PerpTopTokenV3;
  bboPrices: BboPrices;
  favoritedCoins: string[];
  quoteUnit: SizeDisplayUnit;
  marginModePreferences: Record<string, MarginMode>;
  marketSlippage: number;
  soundEnabled: boolean;
  tpslModePreferences: Record<'tp' | 'sl', 'pnl' | 'roi'>;
  tpslIntroShown: Record<'partial' | 'position', boolean>;
  skipMarketCloseConfirm: boolean;
  orderConfirmations: PerpsOrderConfirmations;
  showPopularTradings: boolean;
  candleInterval: string;
}
type Actions = {
  loadPreferences(wallet: WalletControllerType, coin?: string): Promise<void>;
  fetchMarketData(wallet: WalletControllerType): Promise<void>;
  fetchUserFills(): Promise<void>;
  fetchUserFunding(): Promise<void>;
  fetchUserHistoricalOrders(): Promise<void>;
  fetchUserTwapSliceFills(): Promise<void>;
  refreshOpenOrders(): Promise<void>;
  refreshUserAbstractionAndSpot(): Promise<void>;
  addLocalLoadingHistory(items: AccountHistoryItem[]): void;
  fetchUserData(): Promise<void>;
  subscribeUserData(): () => void;
  switchAccount(wallet: WalletControllerType, account?: Account): void;
  selectCoin(coin: string): void;
  setForm(patch: Partial<FormState>): void;
  dispose(): void;
  resetTradingState(): void;
  switchOrderType(type: OrderType): void;
  refreshDex(dex: string): Promise<void>;
  clickPrice(price: string): void;
  setQuoteUnit(wallet: WalletControllerType, unit: SizeDisplayUnit): void;
};
export type TerminalPerpsState = State & Actions;

const formDefaults = (): FormState => ({
  orderType: readOrderType(),
  clickedOrderBookPrice: undefined,
  positionSize: { amount: '', notionalValue: '' },
  percentage: 0,
  sizeDisplayUnit: 'base',
  reduceOnly: false,
  tpslConfig: createDefaultTpSlConfig(),
  limitPrice: '',
  limitOrderType: PERPS_LIMIT_TIF_DEFAULT,
});
const userDefaults = (): UserState => ({
  hasPermission: true,
  currentAccount: undefined,
  isLogin: false,
  needApproveAgent: false,
  needApproveBuilderFee: true,
  userAbstraction: undefined,
  userAbstractionStatus: 'idle',
  userFees: undefined,
  clearinghouseState: undefined,
  clearinghouseStateByDex: {},
  spotState: formatSpotState(),
  isSpotStateReady: false,
  openOrders: [],
  userFills: [],
  userFunding: [],
  historicalOrders: [],
  twapStates: [],
  twapHistory: [],
  twapSliceFills: [],
  localLoadingHistory: [],
  userAccountHistory: [],
});
const assetDefaults = () => ({
  wsActiveAssetCtx: undefined,
  wsActiveAssetData: undefined,
  selectedTokenDetail: undefined,
  bboPrices: { bids1: '', bids5: '', asks1: '', asks5: '' },
});
const defaults = (): State => ({
  ...userDefaults(),
  ...formDefaults(),
  ...assetDefaults(),
  isInitialized: false,
  error: undefined,
  selectedCoin: 'BTC',
  marketData: [],
  marketDataMap: {},
  marketDataCategories: [],
  spotMeta: null,
  spotAssetCtxs: {},
  dexList: [''],
  favoritedCoins: [],
  quoteUnit: 'base',
  marginModePreferences: {},
  marketSlippage: 0.05,
  soundEnabled: true,
  tpslModePreferences: { tp: 'pnl', sl: 'pnl' },
  tpslIntroShown: { partial: false, position: false },
  skipMarketCloseConfirm: false,
  orderConfirmations: { ...DEFAULT_PERPS_ORDER_CONFIRMATIONS },
  showPopularTradings: true,
  candleInterval: '15M',
});

function withDexUpdates(
  current: DexStates,
  updates: [string, ClearinghouseState][]
): Partial<State> {
  let changed = false;
  const next = { ...current };
  for (const [dex, state] of updates) {
    if (state && (!next[dex] || next[dex].time < state.time)) {
      next[dex] = state;
      changed = true;
    }
  }
  if (!changed) return {};
  return {
    clearinghouseStateByDex: next,
    clearinghouseState: mergeClearinghouseStates(next),
  };
}

// Fold deltas in arrival order. Only one Zustand notification per animation frame.
export function frameBatch(commit: (patch: Partial<State>) => void) {
  const pending: Array<(state: State) => Partial<State>> = [];
  let id: number | undefined;
  let disposed = false;
  return {
    push(update: (state: State) => Partial<State>) {
      if (disposed) return;
      pending.push(update);
      if (id === undefined)
        id = requestAnimationFrame(() => {
          id = undefined;
          if (disposed) return;
          // Fold onto the latest snapshot, including HTTP data received since
          // the frame was scheduled.
          const state = useTerminalPerpsStore.getState();
          const patch: Partial<State> = {};
          for (const reduce of pending)
            Object.assign(patch, reduce({ ...state, ...patch }));
          pending.length = 0;
          commit(patch);
        });
    },
    dispose() {
      disposed = true;
      pending.length = 0;
      if (id !== undefined) cancelAnimationFrame(id);
    },
  };
}

function mergeHistory<T>(
  newest: T[],
  old: T[],
  key: (item: T) => string | number,
  time: (item: T) => number
) {
  const seen = new Set<string | number>();
  return [...newest, ...old]
    .sort((a, b) => time(b) - time(a))
    .filter((item) => {
      const id = key(item);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .slice(0, 2000);
}
const fills = (a: Fill[], b: Fill[]) =>
  mergeHistory(
    a,
    b,
    (f) => f.tid,
    (f) => f.time
  );
const funding = (a: FundingHistoryItem[], b: FundingHistoryItem[]) =>
  mergeHistory(
    a,
    b,
    (f) => f.coin + ':' + f.time,
    (f) => f.time
  );
const orders = (a: HistoricalOrder[], b: HistoricalOrder[]) =>
  mergeHistory(
    a,
    b,
    (o) => o.order.oid + '-' + o.status,
    (o) => o.statusTimestamp
  );

const slices = (items: UserTwapSliceFill[], old: UserTwapSliceFill[]) =>
  mergeHistory(
    items,
    old,
    (o) => o.fill.tid,
    (o) => o.fill.time
  );

export function normalizeLedgerUpdates(
  list: UserNonFundingLedgerUpdates[],
  accountAddress?: string
): AccountHistoryItem[] {
  return list
    .filter((item) => {
      const t = item.delta?.type;
      return (
        t === 'deposit' ||
        t === 'withdraw' ||
        t === 'send' ||
        t === 'internalTransfer' ||
        t === 'accountClassTransfer'
      );
    })
    .map((item) => {
      const delta = item.delta as {
        type: string;
        usdc?: string;
        usdcValue?: string;
        fee?: string;
        destination?: string;
        destinationDex?: string;
        user?: string;
        toPerp?: boolean;
      };
      if (delta.type === 'internalTransfer') {
        const realUsdValue = Number(delta.usdc || 0) - Number(delta.fee || 0);
        return {
          time: item.time,
          hash: item.hash,
          type: 'receive' as const,
          status: 'success' as const,
          usdValue: String(realUsdValue),
        };
      }
      const { destination = '', usdcValue = '0', destinationDex, user } = delta;
      if (
        delta.type === 'send' &&
        accountAddress &&
        destination &&
        isSameAddress(destination, accountAddress)
      ) {
        if (user && isSameAddress(user, destination)) {
          return {
            time: item.time,
            hash: item.hash,
            destinationDex,
            type: 'transfer' as const,
            status: 'success' as const,
            usdValue: String(usdcValue),
          };
        }
        return {
          time: item.time,
          hash: item.hash,
          type: 'receive' as const,
          status: 'success' as const,
          usdValue: String(usdcValue),
        };
      }
      if (
        delta.type === 'send' &&
        destination &&
        Object.values(HYPE_EVM_BRIDGE_ADDRESS_MAP).some((addr) =>
          isSameAddress(addr, destination)
        )
      ) {
        return {
          time: item.time,
          hash: item.hash,
          type: 'withdraw' as const,
          status: 'success' as const,
          usdValue: String(usdcValue),
        };
      }
      const normalizedType =
        delta.type === 'accountClassTransfer'
          ? delta.toPerp
            ? 'deposit'
            : 'withdraw'
          : delta.type;
      return {
        time: item.time,
        hash: item.hash,
        type: normalizedType as 'deposit' | 'withdraw' | 'receive',
        status: 'success' as const,
        usdValue: String(delta.usdc || delta.usdcValue || '0'),
      };
    });
}

function showLedgerCompletionToast(item: AccountHistoryItem) {
  const formatted = formatUsdValue(item.usdValue);
  if (item.type === 'transfer') {
    toast.success(
      `${
        item.destinationDex === 'spot'
          ? 'Transferred to Spot'
          : 'Transferred to Perps'
      } ${formatted}`
    );
  } else if (item.type === 'deposit' || item.type === 'receive') {
    toast.success(`Deposited ${formatted}`);
  } else if (item.type === 'withdraw') {
    toast.success(`Withdrew ${formatted}`);
  }
}
export const useTerminalPerpsStore = create<TerminalPerpsState>((set, get) => {
  let unsubscribe: (() => void) | undefined;
  let permissionWallet: WalletControllerType | undefined;
  let generation = 0;
  let refresh = 0;
  let openRequest = 0;
  // Merge HTTP snapshots into the live stream only in the requesting session.
  async function loadStream<T>(
    load: (
      info: ReturnType<typeof getTerminalPerpsSDK>['info'],
      address: string
    ) => Promise<T>,
    merge: (items: T, state: TerminalPerpsState) => Partial<State>
  ) {
    const { currentAccount } = get();
    if (!currentAccount) return;
    const id = generation;
    const items = await load(
      getTerminalPerpsSDK().info,
      currentAccount.address
    );
    if (id === generation && get().currentAccount === currentAccount)
      set(merge(items, get()));
  }
  let preferences = 0;
  const disconnect = () => {
    ++generation;
    permissionWallet = undefined;
    unsubscribe?.();
    unsubscribe = undefined;
    destroyTerminalBboSDK();
    destroyTerminalPerpsSDK();
  };
  return {
    ...defaults(),
    dispose() {
      ++preferences;
      disconnect();
      set(defaults());
    },
    setForm: (patch) => set(patch),

    resetTradingState() {
      set({
        positionSize: { amount: '', notionalValue: '' },
        percentage: 0,
        reduceOnly: false,
        tpslConfig: createDefaultTpSlConfig(),
      });
    },
    switchOrderType(orderType) {
      if (orderType === get().orderType) return;
      try {
        localStorage.setItem(ORDER_KEY, serialized(orderType));
        if (orderType !== 'limit' && orderType !== 'market')
          localStorage.setItem(ADVANCED_KEY, serialized(orderType));
      } catch {
        /* Continue in memory. */
      }
      set({
        orderType,
        positionSize: { amount: '', notionalValue: '' },
        percentage: 0,
      });
    },
    setQuoteUnit(wallet, unit) {
      set({ quoteUnit: unit, sizeDisplayUnit: unit });
      void wallet
        .setPerpsQuoteUnit(unit)
        .catch((error) => set({ error: getErrorMessage(error) }));
    },
    clickPrice(price) {
      set((s) => ({
        clickedOrderBookPrice: {
          price,
          seq: (s.clickedOrderBookPrice?.seq ?? 0) + 1,
        },
      }));
    },
    async refreshDex(dex) {
      const id = generation;
      const account = get().currentAccount;
      if (!account) return;
      const data = await getTerminalPerpsSDK().info.getClearingHouseState(
        account.address,
        dex || undefined
      );
      if (id === generation)
        set(withDexUpdates(get().clearinghouseStateByDex, [[dex, data]]));
    },
    selectCoin(coin) {
      if (!coin || coin === get().selectedCoin) return;
      set({
        selectedCoin: coin,
        ...assetDefaults(),
        selectedTokenDetail: get().selectedTokenDetail,
        ...formDefaults(),
        orderType: get().orderType,
        sizeDisplayUnit: get().sizeDisplayUnit,
      });
    },
    async loadPreferences(wallet, coin) {
      const id = ++preferences;
      const [
        saved,
        favoritedCoins,
        quoteUnit,
        marginModePreferences,
        marketSlippage,
        soundEnabled,
        skipMarketCloseConfirm,
        orderConfirmations,
        showPopularTradings,
        candleInterval,
        tpslModePreferences,
        tpslIntroShown,
      ] = await Promise.all([
        wallet.getPerpsSelectedCoin(),
        wallet.getPerpsFavoritedCoins(),
        wallet.getPerpsQuoteUnit(),
        wallet.getPerpsMarginModePreferences(),
        wallet.getMarketSlippage(),
        wallet.getSoundEnabled(),
        wallet.getSkipMarketCloseConfirm(),
        wallet.getPerpsOrderConfirmations(),
        wallet.getPerpsShowPopularTradings(),
        wallet.getPerpsCandleInterval(),
        wallet.getPerpsTpslModePreferences(),
        wallet.getPerpsTpslIntroShown(),
      ]);
      if (id === preferences)
        set({
          selectedCoin: coin || saved || 'BTC',
          favoritedCoins,
          quoteUnit: quoteUnit ?? 'base',
          sizeDisplayUnit: quoteUnit ?? 'base',
          marginModePreferences,
          marketSlippage,
          soundEnabled,
          skipMarketCloseConfirm,
          orderConfirmations,
          showPopularTradings,
          candleInterval,
          tpslModePreferences,
          tpslIntroShown,
        });
    },
    switchAccount(wallet, account) {
      disconnect();
      permissionWallet = wallet;
      const isLogin = account
        ? applyTerminalPerpsSigner(account, wallet)
        : false;
      set({
        ...userDefaults(),
        ...assetDefaults(),
        ...formDefaults(),
        hasPermission: !account,
        orderType: get().orderType,
        sizeDisplayUnit: get().sizeDisplayUnit,
        currentAccount: account,
        isLogin,
        needApproveAgent: !!account && !isLogin,
        isInitialized: false,
        error: undefined,
      });
    },
    async fetchMarketData(wallet) {
      const id = generation;
      const { info } = getTerminalPerpsSDK();
      const [tokens, metas, dexes, categories, spotMeta] = await Promise.all([
        wallet.openapi.getPerpTopTokenListV3({ dex_id: 'all' }).catch(() => []),
        info.getPerpsAllMetas(),
        info.getPerpDexs(),
        typeof wallet.openapi?.getPerpTokenCategories === 'function'
          ? wallet.openapi
              .getPerpTokenCategories({ lang: 'en-US' })
              .catch(() => [])
          : Promise.resolve([] as PerpTopTokenCategory[]),
        typeof info.getSpotMeta === 'function'
          ? info.getSpotMeta().catch(() => null)
          : Promise.resolve(null),
      ]);
      if (id !== generation) return;
      const dexList = dexes.map((d) => d?.name ?? '');
      const byName = new Map(tokens.map((t) => [t.name, t] as const));
      const marketData: MarketData[] = [];
      metas.forEach((meta, i) => {
        const dexId = dexList[i];
        const quoteAsset = COLLATERAL_TOKEN_TO_QUOTE[meta.collateralToken];
        if (dexId === undefined || !quoteAsset) return;
        const tables = new Map(meta.marginTables);
        meta.universe.forEach((asset, index) => {
          if (asset.isDelisted || getCoinDex(asset.name) !== dexId) return;
          const token = byName.get(asset.name);
          const tiers = tables.get(asset.marginTableId)?.marginTiers;
          marketData.push({
            ...asset,
            index,
            dexId,
            quoteAsset,
            displayName: token?.display_name || asset.name,
            logoUrl: token?.full_logo_url,
            category: token?.category,
            categoryId: token?.category_id || token?.category || '',
            maxLeverage: tiers?.[0]?.maxLeverage ?? asset.maxLeverage,
            maxUsdValueSize:
              tiers?.[1]?.lowerBound ?? String(PERPS_MAX_NTL_VALUE),
            pxDecimals: calcPxDecimals(asset.szDecimals),
          });
        });
      });
      const priority = new Map(tokens.map((t, i) => [t.name, i] as const));
      marketData.sort(
        (a, b) =>
          (priority.get(a.name) ?? Infinity) -
          (priority.get(b.name) ?? Infinity)
      );
      const marketDataMap = Object.fromEntries(
        marketData.map((m) => [m.name, m])
      );
      set({
        marketData,
        marketDataMap,
        marketDataCategories: categories || [],
        spotMeta: spotMeta ?? get().spotMeta,
        dexList,
        isInitialized: true,
      });
    },

    fetchUserFills: () =>
      loadStream(
        (info, a) => info.getUserFills(a),
        (items, s) => ({ userFills: fills(items, s.userFills) })
      ),
    fetchUserHistoricalOrders: () =>
      loadStream(
        (info, a) => info.getUserHistoricalOrders(a),
        (items, s) => ({ historicalOrders: orders(items, s.historicalOrders) })
      ),
    fetchUserFunding: () =>
      loadStream(
        (info, a) => info.getUserFunding(a, 0),
        (items, s) => ({
          userFunding: funding(
            items.map(({ time, delta }) => ({ ...delta, time })),
            s.userFunding
          ),
        })
      ),
    fetchUserTwapSliceFills: () =>
      loadStream(
        (info, a) => info.getUserTwapSliceFills(a),
        (items, s) => ({ twapSliceFills: slices(items, s.twapSliceFills) })
      ),
    addLocalLoadingHistory(items) {
      set((s) => {
        const filtered = items.filter(
          (item) =>
            !s.userAccountHistory.some(
              (h) => h.type === item.type && h.time >= item.time
            )
        );
        if (!filtered.length) return {};
        return {
          localLoadingHistory: [...filtered, ...s.localLoadingHistory].slice(
            0,
            100
          ),
        };
      });
    },
    async refreshUserAbstractionAndSpot() {
      const { currentAccount } = get();
      if (!currentAccount) return;
      const id = generation;
      const { address } = currentAccount;
      const { info } = getTerminalPerpsSDK();
      const [userAbsRes, spotRes] = await Promise.allSettled([
        info.getUserAbstraction(address),
        info.getSpotClearingHouseState(address),
      ]);
      if (
        id !== generation ||
        get().currentAccount?.address?.toLowerCase() !== address.toLowerCase()
      ) {
        return;
      }
      const patch: Partial<State> = {};
      if (userAbsRes.status === 'fulfilled') {
        patch.userAbstraction = userAbsRes.value;
        patch.userAbstractionStatus = 'ready';
      } else {
        patch.userAbstractionStatus = 'error';
      }
      if (spotRes.status === 'fulfilled') {
        patch.spotState = formatSpotState(spotRes.value);
        patch.isSpotStateReady = true;
      }
      if (Object.keys(patch).length) set(patch);
    },
    refreshOpenOrders() {
      const { openOrders, dexList } = get(),
        request = ++openRequest;
      return loadStream(
        (info, a) =>
          Promise.all(
            dexList.map((dex) =>
              info.getFrontendOpenOrders(a, dex || undefined)
            )
          ),
        (items, s) =>
          request === openRequest && s.openOrders === openOrders
            ? { openOrders: items.flat() }
            : {}
      );
    },
    async fetchUserData() {
      const { currentAccount, dexList, spotState } = get();
      if (!currentAccount) return;
      const id = generation;
      const request = ++refresh;
      const { address } = currentAccount;
      const { info } = getTerminalPerpsSDK();
      set({ userAbstractionStatus: 'loading' });
      const apply = (patch: Partial<State>) => {
        if (generation === id && request === refresh) set(patch);
      };
      const tasks = [
        (async () => {
          try {
            const res = await permissionWallet?.openapi.getPerpPermission({
              id: address,
            });
            apply({ hasPermission: Boolean(res?.has_permission) });
          } catch {
            apply({ hasPermission: false });
          }
        })(),
        info.getUserAbstraction(address).then(
          (userAbstraction) =>
            apply({ userAbstraction, userAbstractionStatus: 'ready' }),
          (err) => {
            apply({ userAbstractionStatus: 'error' });
            throw err;
          }
        ),
        info.getUsersFees(address).then((userFees) => apply({ userFees })),
        info
          .getMaxBuilderFee(PERPS_BUILD_FEE_RECEIVE_ADDRESS, address)
          .then((fee) =>
            apply({ needApproveBuilderFee: !(fee >= PERPS_BUILD_FEE) })
          ),
        info.getSpotClearingHouseState(address).then((spot) => {
          if (get().spotState === spotState)
            apply({ spotState: formatSpotState(spot), isSpotStateReady: true });
        }),
        Promise.all(
          dexList.map(
            async (dex): Promise<[string, ClearinghouseState]> => [
              dex,
              await info.getClearingHouseState(address, dex || undefined),
            ]
          )
        ).then((items) =>
          apply(withDexUpdates(get().clearinghouseStateByDex, items))
        ),
        get().refreshOpenOrders(),
        get().fetchUserFills(),
        get().fetchUserHistoricalOrders(),
        get().fetchUserFunding(),
      ];
      const results = await Promise.allSettled(tasks);
      const failure = results.find((r) => r.status === 'rejected');
      if (failure?.status === 'rejected')
        apply({ error: String(failure.reason) });
    },
    subscribeUserData() {
      unsubscribe?.();
      const { ws } = getTerminalPerpsSDK();
      const account = get().currentAccount;
      const batch = frameBatch(set);
      const matches = (user: string) =>
        !!account && user?.toLowerCase() === account.address.toLowerCase();
      let latestAllDexsCtxs:
        | Parameters<
            Parameters<typeof ws.subscribeToAllDexsAssetCtxs>[0]
          >[0]['ctxs']
        | null = null;
      let pendingFastCtxs: Record<string, FFastAssetCtx> | null = null;
      let marketFlushTimer: ReturnType<typeof setTimeout> | null = null;
      let hasFlushedAllDexs = false;
      let hasFlushedFast = false;
      const flushMarketFeeds = () => {
        marketFlushTimer = null;
        const ctxsToApply = latestAllDexsCtxs;
        const fastToApply = pendingFastCtxs;
        latestAllDexsCtxs = null;
        pendingFastCtxs = null;
        if (!ctxsToApply && !fastToApply) return;
        batch.push((state) => {
          const patch: Partial<State> = {};
          if (ctxsToApply) {
            const map = new Map(ctxsToApply);
            let marketChanged = false;
            const marketData = state.marketData.map((m) => {
              const incoming = map.get(m.dexId)?.[m.index];
              if (!incoming) return m;
              if (
                m.markPx === incoming.markPx &&
                m.midPx === incoming.midPx &&
                m.oraclePx === incoming.oraclePx &&
                m.funding === incoming.funding &&
                m.dayNtlVlm === incoming.dayNtlVlm &&
                m.openInterest === incoming.openInterest &&
                m.prevDayPx === incoming.prevDayPx
              ) {
                return m;
              }
              marketChanged = true;
              return {
                ...m,
                ...incoming,
                pxDecimals: calcPxDecimals(
                  m.szDecimals,
                  incoming.markPx ?? m.markPx
                ),
              };
            });
            if (marketChanged) {
              patch.marketData = marketData;
              patch.marketDataMap = Object.fromEntries(
                marketData.map((m) => [m.name, m])
              );
            }
          }
          if (fastToApply) {
            let spotChanged = false;
            let nextSpot: Record<string, FFastAssetCtx> | undefined;
            for (const key of Object.keys(fastToApply)) {
              const prev = state.spotAssetCtxs[key];
              const inc = fastToApply[key];
              const nextMark = inc.markPx ?? prev?.markPx;
              const nextMid = inc.midPx ?? prev?.midPx;
              if (!prev || prev.markPx !== nextMark || prev.midPx !== nextMid) {
                if (!nextSpot) nextSpot = { ...state.spotAssetCtxs };
                nextSpot[key] = { ...prev, ...inc };
                spotChanged = true;
              }
            }
            if (spotChanged && nextSpot) {
              patch.spotAssetCtxs = nextSpot;
            }
          }
          return patch;
        });
      };
      const scheduleMarketFlush = (immediate: boolean) => {
        if (immediate) {
          if (marketFlushTimer !== null) {
            clearTimeout(marketFlushTimer);
            marketFlushTimer = null;
          }
          flushMarketFeeds();
          return;
        }
        if (marketFlushTimer === null) {
          marketFlushTimer = setTimeout(flushMarketFeeds, 500);
        }
      };
      const subs = [
        ws.subscribeToAllDexsAssetCtxs(({ ctxs }) => {
          latestAllDexsCtxs = ctxs;
          const first = !hasFlushedAllDexs;
          hasFlushedAllDexs = true;
          scheduleMarketFlush(first);
        }),
      ];
      if (typeof ws.subscribeToFastAssetCtxs === 'function') {
        subs.push(
          ws.subscribeToFastAssetCtxs((payload) => {
            if (!payload || typeof payload !== 'object') return;
            if (!pendingFastCtxs) pendingFastCtxs = {};
            for (const key of Object.keys(payload)) {
              pendingFastCtxs[key] = {
                ...pendingFastCtxs[key],
                ...payload[key],
              };
            }
            const first = !hasFlushedFast;
            hasFlushedFast = true;
            scheduleMarketFlush(first);
          })
        );
      }
      if (account) {
        subs.push(
          ws.subscribeToAllDexsClearinghouseState(
            account.address,
            ({ user, clearinghouseStates }) => {
              if (matches(user))
                batch.push((s) =>
                  withDexUpdates(s.clearinghouseStateByDex, clearinghouseStates)
                );
            }
          ),
          ws.subscribeToSpotState(({ user, spotState }) => {
            if (matches(user))
              batch.push(() => ({
                spotState: formatSpotState(spotState),
                isSpotStateReady: true,
              }));
          }),
          ws.subscribeToOpenOrders(({ user, orders }) => {
            if (matches(user)) batch.push(() => ({ openOrders: orders ?? [] }));
          }),
          ws.subscribeToUserFills(({ user, fills: items }) => {
            if (matches(user))
              batch.push((s) => ({ userFills: fills(items, s.userFills) }));
          }),
          ws.subscribeToUserFunding(({ user, fundings }) => {
            if (matches(user))
              batch.push((s) => ({
                userFunding: funding(fundings, s.userFunding),
              }));
          }),
          ws.subscribeToUserHistoricalOrders(({ user, orderHistory }) => {
            if (matches(user))
              batch.push((s) => ({
                historicalOrders: orders(orderHistory, s.historicalOrders),
              }));
          }),
          ws.subscribeToUserTwapHistory(({ user, history }) => {
            if (matches(user))
              batch.push((s) => ({
                twapHistory: mergeHistory(
                  history,
                  s.twapHistory,
                  (item) => item.twapId + '-' + item.status.status,
                  (item) => item.time
                ),
              }));
          }),
          ws.subscribeToUserTwapSliceFills(
            ({ user, twapSliceFills: items, isSnapshot }) => {
              if (!matches(user)) return;
              batch.push((s) => {
                if (!isSnapshot) {
                  const seen = new Set(
                    s.twapSliceFills.map((item) => item.fill.tid)
                  );
                  for (const { fill } of items) {
                    if (seen.has(fill.tid)) continue;
                    seen.add(fill.tid);
                    toast.success(
                      'TWAP · ' +
                        (fill.side === 'B' ? 'Bought ' : 'Sold ') +
                        fill.sz +
                        ' ' +
                        formatPerpsCoin(fill.coin) +
                        ' @ $' +
                        fill.px
                    );
                    if (s.soundEnabled) playSound('/sounds/order-filled.mp3');
                  }
                }
                return { twapSliceFills: slices(items, s.twapSliceFills) };
              });
            }
          ),
          ws.subscribeToTwapStates(({ user, states }) => {
            if (matches(user)) batch.push(() => ({ twapStates: states }));
          }),
          ws.subscribeToUserNonFundingLedgerUpdates(
            ({ user, nonFundingLedgerUpdates: updates, isSnapshot }) => {
              if (!matches(user)) return;
              batch.push((s) => {
                const normalized = normalizeLedgerUpdates(
                  updates,
                  s.currentAccount?.address
                );
                if (isSnapshot) {
                  const maxTimeByType: Record<string, number> = {};
                  for (const item of normalized) {
                    const prev = maxTimeByType[item.type];
                    if (prev === undefined || item.time > prev) {
                      maxTimeByType[item.type] = item.time;
                    }
                  }
                  const localLoadingHistory = s.localLoadingHistory.filter(
                    (p) => {
                      const cutoff = maxTimeByType[p.type];
                      return cutoff === undefined || p.time > cutoff;
                    }
                  );
                  return {
                    localLoadingHistory,
                    userAccountHistory: [...normalized].reverse().slice(0, 200),
                  };
                }
                normalized.forEach((item) => showLedgerCompletionToast(item));
                const resolvedTypes = new Set(normalized.map((i) => i.type));
                const localLoadingHistory = s.localLoadingHistory.filter(
                  (p) => !resolvedTypes.has(p.type)
                );
                return {
                  localLoadingHistory,
                  userAccountHistory: [
                    ...normalized,
                    ...s.userAccountHistory,
                  ].slice(0, 200),
                };
              });
            }
          )
        );
      }
      let done = false;
      unsubscribe = () => {
        if (done) return;
        done = true;
        if (marketFlushTimer !== null) {
          clearTimeout(marketFlushTimer);
          marketFlushTimer = null;
        }
        latestAllDexsCtxs = null;
        pendingFastCtxs = null;
        batch.dispose();
        subs.forEach((sub) => sub.unsubscribe());
      };
      return unsubscribe;
    },
  };
});
