import { useSidebarGasBalance } from '../pages/More/GasAccount/balance';
import { formatUsdValue } from '@/ui/utils/number';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router-dom';
import { cn } from '@/ui/utils/cn';
import { GAS_ACCOUNT_PATH, MORE_GROUPS, MoreIconTone } from '../routes';

const TONE_CLASS: Record<MoreIconTone, string> = {
  brand: 'bg-rb-brand-light-1 text-rb-brand-default',
  orange: 'bg-rb-orange-light-1 text-rb-orange-default',
  green: 'bg-rb-green-light-1 text-rb-green-default',
  blue: 'bg-rb-blue-light-1 text-rb-blue-default',
  neutral: 'bg-r-neutral-card-2 text-r-neutral-foot',
};

/** The More page's list of wallet tools and settings. */
export const MoreSidebar = () => {
  const gasBalance = useSidebarGasBalance();
  const { t } = useTranslation();

  return (
    <nav
      aria-label={t('page.terminal.more.label')}
      className="flex flex-col gap-10 rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large font-term p-8"
    >
      {MORE_GROUPS.map((group) => (
        <div key={group.key}>
          {group.titleKey ? (
            <h2 className="px-10 pt-[5px] pb-[3px] text-12 leading-[18px] font-semibold text-term-text-foot">
              {t(group.titleKey)}
            </h2>
          ) : null}
          <ul>
            {group.pages.map(({ path, labelKey, Icon, tone }) => (
              <li key={path}>
                <NavLink
                  to={path}
                  className="flex min-h-[38px] w-full items-center gap-[11px] rounded-[8px] px-10 py-6 text-14 leading-[20px] font-semibold text-term-title-1 hover:bg-term-card-bg-small aria-[current=page]:bg-term-brand-2 aria-[current=page]:text-term-brand-default"
                >
                  <span
                    className={cn(
                      'h-28 w-28 shrink-0 rounded-[8px]',
                      tone ? ['p-[5px]', TONE_CLASS[tone]] : 'p-4'
                    )}
                  >
                    <Icon className="block h-full w-full" />
                  </span>
                  <span className="min-w-0">{t(labelKey)}</span>
                  {path === GAS_ACCOUNT_PATH && gasBalance != null && (
                    <span className="ml-auto text-term-caption-1 text-term-text-body">
                      {formatUsdValue(gasBalance)}
                    </span>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
};
