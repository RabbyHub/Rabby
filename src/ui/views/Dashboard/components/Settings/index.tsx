/* eslint "react-hooks/exhaustive-deps": ["error"] */
/* eslint-enable react-hooks/exhaustive-deps */
import React, { useEffect, useState } from 'react';
import type { DrawerProps } from 'antd';
import { Popup } from 'ui/component';
// Keep this before the component imports below so their styles keep loading
// after it, as they did when everything lived in this file.
import './style.less';

import { SettingsInner } from './SettingsInner';
import { PwdForNonWhitelistedTxModal } from '@/ui/component/Whitelist/Modal';

interface SettingsProps {
  visible?: boolean;
  onClose?: DrawerProps['onClose'];
  autoScrollToBiometric?: boolean;
  onAutoScrollDone?: () => void;
}

const Settings = (props: SettingsProps) => {
  const { visible, onClose, autoScrollToBiometric, onAutoScrollDone } = props;

  const [
    isShowNonWhitelistedTxPwdModal,
    setIsShowNonWhitelistedTxPwdModal,
  ] = useState(false);

  useEffect(() => {
    if (!visible || !autoScrollToBiometric) {
      return;
    }

    const timer = window.setTimeout(() => {
      const target = document.querySelector(
        '.settings-popup-wrapper .js-setting-biometric'
      ) as HTMLElement | null;
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      onAutoScrollDone?.();
    }, 120);

    return () => {
      window.clearTimeout(timer);
    };
  }, [visible, autoScrollToBiometric, onAutoScrollDone]);

  return (
    <>
      <Popup
        visible={visible}
        onClose={onClose}
        height={488}
        push={false}
        bodyStyle={{ height: '100%', padding: '20px 20px 0 20px' }}
        destroyOnClose
        className="settings-popup-wrapper"
        isSupportDarkMode
      >
        <SettingsInner
          visible={visible}
          onOpenNonWhitelistedTxPwdModal={() => {
            setIsShowNonWhitelistedTxPwdModal(true);
          }}
        />
      </Popup>

      <PwdForNonWhitelistedTxModal
        visible={isShowNonWhitelistedTxPwdModal}
        onFinish={() => {
          setIsShowNonWhitelistedTxPwdModal(false);
        }}
        onCancel={() => setIsShowNonWhitelistedTxPwdModal(false)}
      />
    </>
  );
};

export default Settings;
