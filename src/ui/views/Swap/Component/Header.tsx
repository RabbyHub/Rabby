import { ReactComponent as RcIconSwapHistory } from '@/ui/assets/swap/history-cc.svg';

import { PageHeader } from '@/ui/component';
import React, { useCallback, useState } from 'react';
import { useRabbyFee, useSetRabbyFee } from '../hooks';
import { SwapTxHistory } from './History';
import { useTranslation } from 'react-i18next';
import { useSwapStore } from '@/ui/state/swap';
import { RabbyFeePopup } from './RabbyFeePopup';
import { useHistory } from 'react-router-dom';
import { getUiType } from '@/ui/utils';
import { RcIconJumpBoldCC } from '@/ui/assets/dashboard';
const isTab = getUiType().isTab;
const isDesktop = getUiType().isDesktop;

const getContainer = isTab
  ? '.js-rabby-popup-container'
  : isDesktop
    ? '.js-rabby-desktop-swap-container'
    : undefined;

export const Header = ({
  onOpenInTab,
  noShowHeader = false,
}: {
  onOpenInTab?(): void;
  noShowHeader: boolean;
}) => {
  const [historyVisible, setHistoryVisible] = useState(false);
  const { t } = useTranslation();

  const { visible, feeDexDesc, dexName } = useRabbyFee();
  const setRabbyFeeVisible = useSetRabbyFee();

  const openHistory = useCallback(() => {
    setHistoryVisible(true);
  }, []);
  const history = useHistory();

  const gotoDashboard = () => {
    history.push('/dashboard');
  };

  const getSwapSupportedDEXList = useSwapStore(
    (s) => s.getSwapSupportedDEXList
  );

  React.useEffect(() => {
    getSwapSupportedDEXList();
  }, [getSwapSupportedDEXList]);

  return (
    <>
      {!noShowHeader && (
        <PageHeader
          className="mx-[20px] mb-[5px]"
          forceShowBack={!isTab}
          onBack={gotoDashboard}
          canBack={!isTab}
          isShowAccount
          rightSlot={
            <div className="flex items-center gap-[16px] absolute top-[50%] translate-y-[-50%] right-0">
              {isTab ? null : (
                <div
                  className="text-r-neutral-title1 hover:text-r-blue-default cursor-pointer relative hit-slop-8"
                  onClick={() => {
                    onOpenInTab?.();
                  }}
                >
                  <RcIconJumpBoldCC />
                </div>
              )}
              <div
                className="relative hit-slop-8 cursor-pointer text-r-neutral-title1 hover:text-r-blue-default"
                onClick={openHistory}
              >
                <RcIconSwapHistory />
              </div>
            </div>
          }
        >
          {t('page.swap.title')}
        </PageHeader>
      )}
      <SwapTxHistory
        visible={historyVisible}
        onClose={useCallback(() => {
          setHistoryVisible(false);
        }, [])}
        getContainer={getContainer}
      />
      <RabbyFeePopup
        visible={visible}
        dexName={dexName}
        feeDexDesc={feeDexDesc}
        onClose={() => setRabbyFeeVisible({ visible: false })}
        getContainer={getContainer}
      />
    </>
  );
};
