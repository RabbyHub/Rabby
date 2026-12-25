import React from 'react';
import { useTranslation } from 'react-i18next';
import { Tooltip } from 'antd';
import type { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import { cn } from '@/ui/utils/cn';

export function TokenSecurity({ token }: { token: TokenItem }) {
  const { t } = useTranslation();
  const warning =
    token.is_scam || token.is_suspicious || token.low_credit_score;
  const status = warning
    ? t('page.swap.lowCreditModal.title')
    : token.is_verified
    ? t('page.terminal.trade.verified')
    : '';
  return (
    <Tooltip
      trigger={['hover', 'focus']}
      title={
        <div className="break-all font-term">
          <div>
            {token.name} · {token.chain}
          </div>
          {token.id}
          <div>{status}</div>
        </div>
      }
    >
      <span
        tabIndex={0}
        aria-label={`${token.name} ${status} ${token.id}`}
        className={cn(
          'cursor-help text-term-subtitle-18',
          warning ? 'text-term-orange-default' : 'text-term-text-foot'
        )}
      >
        {warning ? '⚠' : 'ⓘ'}
      </span>
    </Tooltip>
  );
}
