import useSyncStaleValue from '@/ui/hooks/useDebounceValue';
import { isSameAddress } from '@/ui/utils';
import { CHAINS_ENUM } from '@/types/chain';
import type { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import type { QuoteProvider } from './quote';

export const isMEVProtectionSupported = (chain: CHAINS_ENUM) =>
  ([CHAINS_ENUM.ETH, CHAINS_ENUM.BSC] as CHAINS_ENUM[]).includes(chain);

interface UseSwapMainRenderStateParams {
  form: {
    chain: CHAINS_ENUM;
    inputAmount: string;
    payToken?: TokenItem;
    receiveToken?: TokenItem;
    inSufficient: boolean;
    inSufficientCanGetQuote: boolean;
  };
  quote: {
    loading: boolean;
    activeProvider?: QuoteProvider;
    showMoreVisible: boolean;
  };
  page: {
    isSupportedChain: boolean;
    hasExternalDapps: boolean;
  };
  directSign: {
    enabled: boolean;
    accountType?: string;
    buildLoading: boolean;
    currentTxsLength: number;
    awaitingTopUpResume: boolean;
    depositFlowActive: boolean;
  };
  pending: {
    type: 'swap' | 'approveSwap';
    approveHash?: string;
  };
}

export const useSwapMainRenderState = ({
  form,
  quote,
  page,
  directSign,
  pending,
}: UseSwapMainRenderStateParams) => {
  const amountAvailable = Number(form.inputAmount) > 0;
  const hasTokenPair = !!form.payToken && !!form.receiveToken;
  const isSameTokenPair =
    !!form.payToken &&
    !!form.receiveToken &&
    isSameAddress(form.payToken.id, form.receiveToken.id);
  const isShowMoreVisible =
    quote.showMoreVisible &&
    amountAvailable &&
    form.inSufficientCanGetQuote &&
    hasTokenPair;
  const noQuoteOrigin =
    amountAvailable &&
    form.inSufficientCanGetQuote &&
    !quote.loading &&
    hasTokenPair &&
    !quote.activeProvider;
  const noQuote = useSyncStaleValue(noQuoteOrigin, 10);
  const swapBtnDisabled = page.isSupportedChain
    ? quote.loading ||
      !hasTokenPair ||
      !amountAvailable ||
      form.inSufficient ||
      !quote.activeProvider
    : !page.hasExternalDapps;
  const canPrepareDirectSign =
    directSign.enabled &&
    !swapBtnDisabled &&
    !!quote.activeProvider &&
    !directSign.awaitingTopUpResume &&
    !directSign.depositFlowActive;
  const quoteListRenderData =
    form.payToken && form.receiveToken && form.chain
      ? {
          payToken: form.payToken,
          receiveToken: form.receiveToken,
          chain: form.chain,
        }
      : null;

  return {
    amountAvailable,
    swapBtnDisabled,
    showMEVGuardedSwitch: isMEVProtectionSupported(form.chain),
    directSignTxPreparing:
      canPrepareDirectSign &&
      (directSign.buildLoading || !directSign.currentTxsLength),
    noQuote,
    showUnsupportedChainTips: !page.isSupportedChain,
    showPendingTxItem:
      amountAvailable && pending.type === 'swap'
        ? false
        : !!pending.approveHash ||
          Boolean(!isShowMoreVisible && !quote.activeProvider?.quote),
    showQuoteDetails:
      hasTokenPair &&
      !isSameTokenPair &&
      page.isSupportedChain &&
      amountAvailable,
    showSubmitTooltip:
      (!page.isSupportedChain && !page.hasExternalDapps) ||
      (form.inSufficient && !!quote.activeProvider),
    showDirectSignButton: directSign.enabled && !!directSign.accountType,
    quoteListRenderData,
  };
};
