import type { TxHistoryItemRow } from '@/db/schema/history';
import type { AbstractPortfolioToken } from '@/ui/utils/portfolio/types';
import type { StorageTableName } from '../storage/schema';

/**
 * 业务数据层标准接口入参、出参与不可变快照类型定义。
 */

export interface GetTokenListParams {
  address: string;
  chainId?: string;
}

export interface GetTokenListResult {
  tokens: AbstractPortfolioToken[];
  allDisplayTokens: AbstractPortfolioToken[];
  coreDisplayTokensUsdTotal: number;
  totalTokenUsdValue: number;
  chainUsdTotals: Record<string, number>;
}

export interface GetTokenDetailParams {
  address: string;
  chainId: string;
  tokenId: string;
}

export interface GetTokenDetailResult {
  token: AbstractPortfolioToken | null;
}

export interface GetTxHistoryParams {
  address: string;
  chainId?: string;
  tokenId?: string;
  filterScam?: boolean;
  /** 排序后的小写信任签名地址数组（禁止直接传 Set） */
  trustedSigners?: string[];
  limit?: number;
}

export interface GetTxHistoryResult {
  history: TxHistoryItemRow[];
}

export interface GetTokenTotalBalanceParams {
  address: string;
}

export interface GetTokenTotalBalanceResult {
  totalCoreUsdValue: number;
  chainUsdTotals: Record<string, number>;
  tokenCount: number;
}

export interface BusinessApiMap {
  getTokenList: {
    params: GetTokenListParams;
    result: GetTokenListResult;
  };
  getTokenDetail: {
    params: GetTokenDetailParams;
    result: GetTokenDetailResult;
  };
  getTxHistory: {
    params: GetTxHistoryParams;
    result: GetTxHistoryResult;
  };
  getTokenTotalBalance: {
    params: GetTokenTotalBalanceParams;
    result: GetTokenTotalBalanceResult;
  };
}

export type BusinessApiName = keyof BusinessApiMap;

export interface BusinessQuerySnapshot<K extends BusinessApiName> {
  readonly data: BusinessApiMap[K]['result'] | undefined;
  readonly isLoading: boolean;
  readonly error: Error | null;
  readonly revision: number;
  readonly computedAt: number; // Unix 秒
}

export interface ActiveSubscriptionInfo {
  key: string;
  apiName: BusinessApiName;
  address: string;
  subscriberCount: number;
  dependsOn: StorageTableName[];
  revision: number;
  computedAt: number; // Unix 秒
}

/** 业务计算上下文（外部注入链校验函数，避免 business/ 直接依赖 @/utils/chain） */
export interface QueryComputeContext {
  isValidChain?: (chainId: string) => boolean;
}
