import React, { useEffect } from 'react';
import { useLocation } from 'react-router';
import { getUiType, useWallet } from '../utils';
import { CommonPopup } from '@/ui/views/CommonPopup';
import { ga4 } from '@/utils/analytics/ga4';
import { PortalHost } from '../component/PortalHost';
import {
  GlobalSignerPortal,
  GlobalTypedDataSignerPortal,
} from '../component/MiniSignV2/components';

const LogPageView = () => {
  // The pathname leaves out the query, which can carry an address.
  const { pathname } = useLocation();

  useEffect(() => {
    ga4.firePageViewEvent({
      pageLocation: pathname,
    });
  }, [pathname]);

  return null;
};

// useWallet() subscribes to WalletContext, whose value changes with the
// CommonPopup view state. Keep it out of MainLayout so opening or closing a
// common popup does not re-render every overlay.
const LogUserActive = () => {
  const wallet = useWallet();

  useEffect(() => {
    (async () => {
      const UIType = getUiType();
      if (UIType.isNotification || UIType.isPop) {
        const hasOtherProvider = await wallet.getHasOtherProvider();
        ga4.fireEvent(
          UIType.isPop
            ? `Popup_${hasOtherProvider ? 'HasMM' : 'NoMM'}`
            : `Request_${hasOtherProvider ? 'HasMM' : 'NoMM'}`,
          {
            event_category: 'User Active',
          }
        );
      }
    })();
  }, [wallet]);

  return null;
};

// Overlays shared by every page outside the desktop UI.
const MainLayout = () => {
  return (
    <>
      <LogPageView />
      <CommonPopup />
      <PortalHost />
      <GlobalSignerPortal />
      <GlobalTypedDataSignerPortal />
      <LogUserActive />
    </>
  );
};

export default MainLayout;
