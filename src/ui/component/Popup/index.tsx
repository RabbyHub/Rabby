import { ConfigProvider, Drawer, DrawerProps } from 'antd';
import clsx from 'clsx';
import React, { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { antdConfig } from '@/ui/style/antdTheme';
import './index.css';
import { ReactComponent as RcIconCloseCC } from 'ui/assets/component/close-cc.svg';

const closeIcon = (
  <RcIconCloseCC className="w-[20px] h-[20px] text-r-neutral-foot" />
);

export interface PopupProps extends DrawerProps {
  onCancel?(): void;
  children?: ReactNode;
  isSupportDarkMode?: boolean;
  isNew?: boolean;
  isLoading?: boolean;
}

// antd 4 put a Drawer's className and style on its root; antd 6 puts them on
// the panel and takes rootClassName and rootStyle for the root. The drawer CSS
// and callers here expect the root.
const Popup = ({
  children,
  closable = false,
  placement = 'bottom',
  className,
  rootClassName,
  style,
  rootStyle,
  onClose,
  onCancel,
  isSupportDarkMode,
  isNew,
  ...rest
}: PopupProps) => (
  <Drawer
    onClose={onClose || onCancel}
    closable={closable}
    placement={placement}
    rootClassName={clsx(
      'custom-popup',
      isSupportDarkMode && 'is-support-darkmode',
      className,
      rootClassName,
      {
        'is-new': isNew,
      }
    )}
    rootStyle={style || rootStyle ? { ...style, ...rootStyle } : undefined}
    destroyOnHidden
    closeIcon={closeIcon}
    {...rest}
  >
    {children}
  </Drawer>
);

const open = (
  config: PopupProps & {
    content?: ReactNode;
  }
) => {
  const container = document.createDocumentFragment();
  const root = createRoot(container);

  function destroy() {
    root.unmount();
  }

  function render({ open = true, content, onClose, onCancel, ...props }: any) {
    setTimeout(() => {
      const handleCancel = () => {
        close && close();
        onClose && onClose();
        onCancel && onCancel();
      };
      root.render(
        <ConfigProvider {...antdConfig}>
          <Popup open={false} onClose={handleCancel} {...props}>
            {content}
          </Popup>
        </ConfigProvider>
      );
      if (open) {
        setTimeout(() => {
          root.render(
            <ConfigProvider {...antdConfig}>
              <Popup open={open} onClose={handleCancel} {...props}>
                {content}
              </Popup>
            </ConfigProvider>
          );
        });
      }
    });
  }

  function close() {
    render({
      open: false,
      afterOpenChange: (v) => {
        if (!v) {
          destroy();
        }
      },
    });
  }

  render(config);
  return {
    destroy: close,
  };
};

Popup.open = Popup.info = open;

export default Popup;
