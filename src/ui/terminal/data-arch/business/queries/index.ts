import type { StorageReadStore, StorageTableName } from '../../storage/schema';
import type {
  BusinessApiMap,
  BusinessApiName,
  GetTokenDetailParams,
  GetTokenListParams,
  GetTokenTotalBalanceParams,
  GetTxHistoryParams,
  QueryComputeContext,
} from '../types';
import { computeTxHistory } from './historyQueries';
import {
  computeTokenDetail,
  computeTokenList,
  computeTokenTotalBalance,
} from './tokenQueries';

/**
 * 业务接口库注册表与表依赖声明。
 * 注意：getTxHistory 仅依赖 user_block_event 与 token_profile，不订阅高频 token_price 推送。
 */
export const BUSINESS_API_TABLE_DEPS: Record<
  BusinessApiName,
  StorageTableName[]
> = {
  getTokenList: ['user_token_balance', 'token_price', 'token_profile'],
  getTokenDetail: ['user_token_balance', 'token_price', 'token_profile'],
  getTxHistory: ['user_block_event', 'token_profile'],
  getTokenTotalBalance: ['user_token_balance', 'token_price', 'token_profile'],
};

export const executeBusinessQuery = async <K extends BusinessApiName>(
  store: StorageReadStore,
  apiName: K,
  params: BusinessApiMap[K]['params'],
  ctx: QueryComputeContext = {}
): Promise<BusinessApiMap[K]['result']> => {
  switch (apiName) {
    case 'getTokenList':
      return (await computeTokenList(
        store,
        params as GetTokenListParams,
        ctx
      )) as BusinessApiMap[K]['result'];
    case 'getTokenDetail':
      return (await computeTokenDetail(
        store,
        params as GetTokenDetailParams,
        ctx
      )) as BusinessApiMap[K]['result'];
    case 'getTxHistory':
      return (await computeTxHistory(
        store,
        params as GetTxHistoryParams
      )) as BusinessApiMap[K]['result'];
    case 'getTokenTotalBalance':
      return (await computeTokenTotalBalance(
        store,
        params as GetTokenTotalBalanceParams,
        ctx
      )) as BusinessApiMap[K]['result'];
    default:
      throw new Error(`未知业务接口: ${String(apiName)}`);
  }
};

export { computeTxHistory } from './historyQueries';
export {
  computePrice24hChangeRatio,
  computeTokenDetail,
  computeTokenList,
  computeTokenTotalBalance,
} from './tokenQueries';
