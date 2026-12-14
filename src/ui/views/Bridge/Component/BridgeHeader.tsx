import { ReactComponent as RcIconHistory } from '@/ui/assets/swap/history-cc.svg';
import { ReactComponent as RcIconHistoryPending } from '@/ui/assets/bridge/IconHistoryPendingCC.svg';

import { PageHeader } from '@/ui/component';
import React, { useCallback, useEffect } from 'react';
import { useSetSettingVisible, useSettingVisible } from '../hooks';
import { BridgeTxHistory } from './BridgeHistory';
import { useTranslation } from 'react-i18next';
import { useRabbyDispatch } from '@/ui/store';
import { RabbyFeePopup } from '../../Swap/Component/RabbyFeePopup';
import { getUiType } from '@/ui/utils';
import { useHistory } from 'react-router-dom';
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
  noShowHeader,
  historyVisible,
  setHistoryVisible,
  showPending = false,
}: {
  onOpenInTab?(): void;
  noShowHeader: boolean;
  historyVisible: boolean;
  setHistoryVisible: (visible: boolean) => void;
  showPending?: boolean;
}) => {
  const feePopupVisible = useSettingVisible();
  const setFeePopupVisible = useSetSettingVisible();
  const { t } = useTranslation();

  const dispath = useRabbyDispatch();

  const openHistory = useCallback(() => {
    setHistoryVisible(true);
  }, [setHistoryVisible]);

  const gotoDashboard = () => {
    history.push('/dashboard');
  };

  const closeFeePopup = useCallback(() => {
    setFeePopupVisible(false);
  }, [setFeePopupVisible]);

  useEffect(() => {
    dispath.bridge.fetchAggregatorsList();
    dispath.bridge.fetchSupportedChains();
  }, [dispath.bridge]);
  const history = useHistory();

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
                {showPending ? (
                  <RcIconHistoryPending className="block [&_[data-pending-ring]]:animate-spin [&_[data-pending-ring]]:[animation-duration:1.5s]" />
                ) : (
                  <RcIconHistory />
                )}
              </div>
            </div>
          }
        >
          {t('page.bridge.title')}
        </PageHeader>
      )}
      <BridgeTxHistory
        visible={historyVisible}
        onClose={useCallback(() => {
          setHistoryVisible(false);
        }, [setHistoryVisible])}
        getContainer={getContainer}
      />
      <RabbyFeePopup
        type="bridge"
        visible={feePopupVisible}
        onClose={closeFeePopup}
        getContainer={getContainer}
      />
    </>
  );
};
