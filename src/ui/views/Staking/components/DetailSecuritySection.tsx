import React from 'react';
import { useTranslation } from 'react-i18next';

import { openInTab } from '@/ui/utils';
import { cn } from '@/ui/utils/cn';

import { ExternalIcon } from '../icons';
import {
  formatStakingAuditDate,
  getStakingAuditFirmLogoUrl,
  getStakingSecurityAudits,
} from '../data/securityAudits';
import type { StakingPool } from '../types';

const AuditFirmBadge = ({ auditFirm }: { auditFirm: string }) => {
  const logoUrl = getStakingAuditFirmLogoUrl(auditFirm);

  return (
    <span
      className="flex h-16 w-16 flex-[0_0_16px] items-center justify-center overflow-hidden rounded-full bg-r-neutral-line"
      aria-hidden="true"
    >
      {logoUrl ? (
        <img
          className="h-full w-full object-contain"
          src={logoUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={(event) => {
            event.currentTarget.style.display = 'none';
          }}
        />
      ) : null}
    </span>
  );
};

const GRID = 'grid w-[368px] grid-cols-[80px_80px_80px] gap-x-[64px]';

export const SecurityTab = ({ pool }: { pool: StakingPool }) => {
  const { t } = useTranslation();
  const audits = getStakingSecurityAudits(pool);

  return (
    <div className="flex w-[400px] flex-col px-16 pb-[41px]">
      <div className="text-15 font-bold text-(--staking-section-title-color)">
        {t('page.staking.security.certifications')}
      </div>
      {audits.length ? (
        <div className="mt-16 flex w-[368px] flex-col">
          <div className={cn(GRID, 'text-12 font-normal text-r-neutral-foot')}>
            <span>{t('page.staking.security.certifiedBy')}</span>
            <span>{t('page.staking.security.certifiedOn')}</span>
            <span className="text-right">
              {t('page.staking.security.action')}
            </span>
          </div>
          <div className="mt-20 flex flex-col gap-16">
            {audits.map((audit) => (
              <div
                className={cn(
                  GRID,
                  'min-h-16 items-center text-13 leading-[16px] font-normal text-r-neutral-title1'
                )}
                key={audit.auditReportUrl}
              >
                <div
                  className="flex min-w-0 items-center gap-4 whitespace-nowrap"
                  title={audit.auditFirm}
                >
                  <AuditFirmBadge auditFirm={audit.auditFirm} />
                  <span className="min-w-0 truncate">{audit.auditFirm}</span>
                </div>
                <div className="whitespace-nowrap" title={audit.auditScope}>
                  {formatStakingAuditDate(audit.auditDate)}
                </div>
                <button
                  type="button"
                  className="flex min-w-0 items-center justify-end gap-4 border-0 bg-transparent p-0 text-13 leading-[16px] font-normal whitespace-nowrap text-r-neutral-title1"
                  onClick={() => openInTab(audit.auditReportUrl, false)}
                  title={audit.auditScope}
                >
                  <span>{t('page.staking.security.view')}</span>
                  <ExternalIcon className="h-[13px] w-[13px] flex-[0_0_13px]" />
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="py-[42px] text-center text-13 leading-[18px] text-r-neutral-foot">
          {t('page.staking.security.noCertificationData')}
        </div>
      )}
    </div>
  );
};
