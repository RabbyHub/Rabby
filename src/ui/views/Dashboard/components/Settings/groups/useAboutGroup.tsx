import React from 'react';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import { useHistory } from 'react-router-dom';
import IconTwitterHover from 'ui/assets/twitter-hover.svg';
import { ReactComponent as RcIconTwitter } from 'ui/assets/twitter.svg';
import { ReactComponent as RcIconSettingsAboutFollowUs } from 'ui/assets/dashboard/settings/follow-us.svg';
import { ReactComponent as RcIconSettingsAboutSupporetedChains } from 'ui/assets/dashboard/settings/supported-chains.svg';
import { ReactComponent as RcIconSettingsAboutVersion } from 'ui/assets/dashboard/settings/version.svg';
import { ReactComponent as RcIconFeedback } from 'ui/assets/dashboard/settings/feedback.svg';
import ThemeIcon from '@/ui/component/ThemeMode/ThemeIcon';
import { openInTab } from 'ui/utils';
import { getChainList } from '@/utils/chain';
import {
  SettingArrowIcon,
  SettingValueWithArrow,
} from '../components/SettingRowParts';
import type { SettingGroup } from '../types';

export const useAboutGroup = ({
  hasNewVersion,
  onCheckUpdate,
}: {
  hasNewVersion: boolean;
  onCheckUpdate: () => void;
}): SettingGroup => {
  const { t } = useTranslation();
  const history = useHistory();

  return {
    label: t('page.dashboard.settings.aboutUs'),
    items: [
      {
        leftIcon: RcIconFeedback,
        content: t('page.dashboard.home.panel.feedback'),
        onClick: () => {
          openInTab('https://support.rabby.io/en/');
        },
      },
      {
        leftIcon: RcIconSettingsAboutVersion,
        content: t('page.dashboard.settings.currentVersion'),
        onClick: () => {
          onCheckUpdate();
        },
        rightIcon: (
          <>
            <span
              className="text-14 mr-[8px] text-r-neutral-foot"
              role="button"
              onClick={(evt) => {
                evt.stopPropagation();
                onCheckUpdate();
              }}
            >
              {process.env.release}
              <span
                className={clsx(
                  'text-r-red-default ml-2',
                  !hasNewVersion && 'hidden'
                )}
              >
                (
                <span
                  className={clsx('underline')}
                  role="button"
                  onClick={(evt) => {
                    evt.stopPropagation();
                    onCheckUpdate();
                  }}
                >
                  {t('page.dashboard.settings.updateAvailable')}
                </span>
                )
              </span>
            </span>
            <SettingArrowIcon />
          </>
        ),
      },
      {
        leftIcon: RcIconSettingsAboutSupporetedChains,
        content: t('page.dashboard.settings.supportedChains'),
        onClick: () => {
          history.push('/settings/chain-list');
        },
        rightIcon: (
          <SettingValueWithArrow value={getChainList('mainnet').length} />
        ),
      },
      {
        leftIcon: RcIconSettingsAboutFollowUs,
        content: t('page.dashboard.settings.followUs'),
        rightIcon: (
          <>
            <a
              href="https://twitter.com/rabby_io"
              target="_blank"
              rel="noreferrer"
              className="ml-12 group"
            >
              <ThemeIcon
                src={RcIconTwitter}
                className="w-20 group-hover:w-0 group-hover:h-0 group-hover:overflow-hidden"
              />
              <ThemeIcon
                src={IconTwitterHover}
                className="w-0 h-0 overflow-hidden group-hover:w-20 group-hover:h-20"
              />
            </a>
          </>
        ),
      },
    ],
  };
};
