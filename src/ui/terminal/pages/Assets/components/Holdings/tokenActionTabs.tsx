import React from 'react';
import {
  RcIconBridgeCC,
  RcIconGasTopUpCC,
  RcIconSendCC,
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

/** 复用 Figma 规范（149:32352 / activity-perps.svg）的 Perps 轮廓，改为 currentColor 以随 Tab 状态变色 */
const PerpsSpecIcon = () => (
  <svg
    viewBox="0 0 40 40"
    fill="none"
    className="block h-16 w-16"
    aria-hidden="true"
  >
    <path
      d="M34.5214 19.7383C34.5488 22.3109 34.0334 24.7691 33.0209 27.1177C31.5751 30.462 28.1088 33.1967 24.9434 30.2858C22.362 27.9133 21.8831 25.0413 18.0154 24.3363C12.898 23.6883 12.7749 27.9419 9.43174 28.6422C5.70547 29.4331 4.46946 22.8873 4.52419 19.9146C4.57892 16.9418 5.33604 12.7638 8.57429 12.7638C12.3006 12.7638 12.5514 16.7124 17.2811 16.3933C21.9652 16.0598 22.0473 11.8729 25.1076 9.24794C27.7484 6.98027 30.8544 8.6429 32.4097 11.3727C33.851 13.8976 34.4849 16.8608 34.5168 19.7383H34.5214Z"
      stroke="currentColor"
      strokeWidth="3.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const DEFAULT_TOKEN_ACTION_TABS: readonly TokenActionTabDefinition[] = [
  {
    key: 'sell',
    label: 'Sell',
    icon: <RcIconSwapCC className="block h-16 w-16" />,
  },
  {
    key: 'bridge',
    label: 'Bridge',
    icon: <RcIconBridgeCC className="block h-16 w-16" />,
  },
  {
    key: 'send',
    label: 'Send',
    icon: <RcIconSendCC className="block h-16 w-16" />,
  },
  {
    key: 'perps',
    label: 'Perps',
    icon: <PerpsSpecIcon />,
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
    icon: <RcIconGasTopUpCC className="block h-16 w-16" />,
  },
];

export const resolveVisibleTokenActionTabs = (
  tabs: readonly TokenActionTabDefinition[],
  token: AbstractPortfolioToken
): TokenActionTabDefinition[] =>
  tabs.filter((tab) => (tab.isVisible ? tab.isVisible(token) : true));
