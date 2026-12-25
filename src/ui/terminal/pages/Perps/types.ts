import type {
  AssetInfo,
  AssetCtx,
  AssetPosition,
  SpotClearinghouseState,
  WsUserFunding,
  WsTwapStates,
} from '@rabby-wallet/hyperliquid-sdk';
import type { PerpsQuoteAsset } from '@/utils/perps/quoteAsset';
import type { WalletControllerType } from '@/ui/utils/WalletContext';

export type {
  OpenOrder,
  WsFill as Fill,
  UserHistoricalOrders as HistoricalOrder,
  WsLevel as OrderBookLevel,
  WsTrade as TradeItem,
} from '@rabby-wallet/hyperliquid-sdk';
export type Account = Parameters<
  WalletControllerType['signPerpsTypedData']
>[0]['account'];
export type Position = AssetPosition['position'];
export type FundingHistoryItem = Omit<
  WsUserFunding['fundings'][number],
  'nSamples'
>;
export type TwapState = WsTwapStates['states'][number];
export type SpotBalance = SpotClearinghouseState['balances'][number] & {
  available: string;
};
export type SpotState = Omit<SpotClearinghouseState, 'balances'> & {
  balances: SpotBalance[];
  balancesMap: Record<string, SpotBalance>;
  accountValue: string;
  availableToTrade: string;
};
export interface MarketData extends AssetInfo, Partial<AssetCtx> {
  index: number;
  dexId: string;
  displayName: string;
  logoUrl?: string;
  category?: string;
  categoryId?: string;
  quoteAsset: PerpsQuoteAsset;
  pxDecimals: number;
  maxUsdValueSize: string;
}
export type MarketDataMap = Record<string, MarketData>;
export type BboPrices = {
  bids1: string;
  bids5: string;
  asks1: string;
  asks5: string;
};
export type OrderSide = typeof OrderSide[keyof typeof OrderSide];
export type OrderType = typeof OrderType[keyof typeof OrderType];
export type LimitOrderType = 'Gtc' | 'Ioc' | 'Alo';
export type MarginMode = 'cross' | 'isolated';
export type SizeDisplayUnit = 'usd' | 'base';
export type PositionSize = {
  amount: string;
  notionalValue: string;
  inputSource?: 'amount' | 'notional' | 'slider';
};

export const OrderSide = { BUY: 'buy', SELL: 'sell' } as const;
export const OrderType = {
  MARKET: 'market',
  LIMIT: 'limit',
  STOP_LIMIT: 'stopLimit',
  STOP_MARKET: 'stopMarket',
  TAKE_LIMIT: 'takeLimit',
  TAKE_MARKET: 'takeMarket',
  SCALE: 'scale',
  TWAP: 'twap',
} as const;
export interface TradingPosition {
  size: number;
  side: 'Long' | 'Short';
  entryPrice: number;
  leverage: number;
  marginUsed: number;
  liquidationPrice: number;
  unrealizedPnl: number;
}

export type TPSLSettingMode = 'price' | 'pnl' | 'roi';

export interface TPSLConfigItem {
  settingMode: TPSLSettingMode;
  value: string; // unified input value (price in Price mode, USDC amount in PNL mode, percentage in ROI mode)
  error: string;
  // Computed trigger prices for both directions (used in PNL/ROI modes)
  buyTriggerPrice: string;
  sellTriggerPrice: string;
  // Computed estimated PnL (used in Price mode)
  estimatedPnl: string;
  estimatedPnlPercent: string;
}

export interface TPSLConfig {
  enabled: boolean;
  takeProfit: TPSLConfigItem;
  stopLoss: TPSLConfigItem;
}

export interface OrderSideInfo {
  liqPrice: string;
  /** Numeric twin of `liqPrice`; null when there is no liquidation price. */
  liqPriceNum: number | null;
  cost: string;
  max: string;
}

export type TpSlConfig = TPSLConfig;
export type PositionTriggers = {
  enabled: boolean;
  tpTriggerPx?: string;
  slTriggerPx?: string;
};
export const createDefaultTpSlConfig = (): TpSlConfig => {
  const item = (name: 'takeProfit' | 'stopLoss'): TPSLConfigItem => {
    let settingMode: TPSLSettingMode = 'price';
    try {
      const saved = localStorage.getItem('perps_tpsl_mode_' + name);
      if (saved === 'pnl' || saved === 'roi') settingMode = saved;
    } catch {
      /* Storage may be unavailable. */
    }
    return {
      settingMode,
      value: '',
      error: '',
      buyTriggerPrice: '',
      sellTriggerPrice: '',
      estimatedPnl: '',
      estimatedPnlPercent: '',
    };
  };
  return {
    enabled: false,
    takeProfit: item('takeProfit'),
    stopLoss: item('stopLoss'),
  };
};

export type PerpsPopupAction =
  | 'deposit'
  | 'withdraw'
  | 'swap'
  | 'enable-unified'
  | 'transfer-to-perps';
export type AccountHistoryItem = {
  time: number;
  hash: string;
  type: 'deposit' | 'withdraw' | 'receive' | 'transfer';
  status: 'pending' | 'success' | 'failed';
  usdValue: string;
  destinationDex?: string;
};
export type LocalLoadingHistoryItem = AccountHistoryItem;
