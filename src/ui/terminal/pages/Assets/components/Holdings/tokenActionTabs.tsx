import React from 'react';
import {
  RcIconBridgeCC,
  RcIconGasTopUpCC,
  RcIconSwapCC,
} from 'ui/assets/terminal';
import type { AbstractPortfolioToken } from '@/ui/utils/portfolio/types';

const PerpsDepositPanel = React.lazy(
  () => import('../../../Perps/components/TokenDepositPanel')
);

export type TokenActionTabKey = string;

export type TokenActionTabRenderProps = {
  token: AbstractPortfolioToken;
  tab: TokenActionTabDefinition;
  account?: import('../../../Perps/types').Account;
  hiddenBalance?: boolean;
  onRefresh?: () => Promise<void>;
};

/**
 * Extensible action-tab contract for the Token detail workspace.
 * To add, remove, reorder, or conditionally hide a tab, edit
 * `DEFAULT_TOKEN_ACTION_TABS` (or pass a custom array to `TokenDetailPane`).
 * To mount a real business feature later, attach `renderPanel` to that entry.
 */
export type TokenActionTabDefinition = {
  key: TokenActionTabKey;
  label: string;
  icon: React.ReactNode;
  isVisible?: (token: AbstractPortfolioToken) => boolean;
  renderPanel?: (props: TokenActionTabRenderProps) => React.ReactNode;
};

const SendPaperPlaneIcon = () => (
  <svg viewBox="0 0 16 16" fill="none" className="h-14 w-14" aria-hidden="true">
    <path
      d="M14 2L7.3 8.7M14 2L9.6 14L7.3 8.7L2 6.4L14 2Z"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const PerpsGamepadIcon = () => (
  <svg viewBox="0 0 16 16" fill="none" className="h-14 w-14" aria-hidden="true">
    <path
      d="M4.6 5.8H11.4C12.8 5.8 14 7 14 8.4V9.6C14 11 12.8 12.2 11.4 12.2C10.6 12.2 9.9 11.8 9.5 11.1L9.1 10.4H6.9L6.5 11.1C6.1 11.8 5.4 12.2 4.6 12.2C3.2 12.2 2 11 2 9.6V8.4C2 7 3.2 5.8 4.6 5.8Z"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
    <circle cx="5.6" cy="8.5" r="0.75" fill="currentColor" />
    <circle cx="10.4" cy="8.5" r="0.75" fill="currentColor" />
  </svg>
);

export const DEFAULT_TOKEN_ACTION_TABS: readonly TokenActionTabDefinition[] = [
  {
    key: 'sell',
    label: 'Sell',
    icon: <RcIconSwapCC className="h-14 w-14" />,
  },
  {
    key: 'bridge',
    label: 'Bridge',
    icon: <RcIconBridgeCC className="h-14 w-14" />,
  },
  {
    key: 'send',
    label: 'Send',
    icon: <SendPaperPlaneIcon />,
  },
  {
    key: 'perps',
    label: 'Perps',
    icon: <PerpsGamepadIcon />,
    renderPanel: ({ token, account, hiddenBalance, onRefresh }) =>
      account && (
        <React.Suspense fallback={<span role="status">…</span>}>
          <PerpsDepositPanel
            key={[
              account.address,
              account.type,
              account.brandName,
              token.chain,
              token._tokenId,
            ].join(':')}
            account={account}
            chainId={token.chain}
            tokenId={token._tokenId}
            hiddenBalance={hiddenBalance}
            onRefresh={onRefresh}
          />
        </React.Suspense>
      ),
  },
  {
    key: 'gas',
    label: 'Gas',
    icon: <RcIconGasTopUpCC className="h-14 w-14" />,
  },
];

export const resolveVisibleTokenActionTabs = (
  tabs: readonly TokenActionTabDefinition[],
  token: AbstractPortfolioToken
): TokenActionTabDefinition[] =>
  tabs.filter((tab) => (tab.isVisible ? tab.isVisible(token) : true));
