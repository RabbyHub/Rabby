import React from 'react';
import { Modal, ModalFuncProps, ModalProps } from 'antd';
import cx from 'clsx';
import { SvgIconCross } from 'ui/assets';
import { ReactComponent as RcIconCloseCC } from 'ui/assets/component/close-cc.svg';

import './index.css';

const closeIcon = (
  <SvgIconCross className="w-14 fill-current text-r-neutral-foot" />
);

export const modalCloseIcon20 = (
  <RcIconCloseCC className="w-[20px] h-[20px] text-r-neutral-foot" />
);

const CustomModal = (props: ModalProps) => (
  <Modal
    width="360px"
    footer={null}
    centered
    closeIcon={closeIcon}
    {...props}
  />
);

const info = ({ className, ...rest }: ModalFuncProps) =>
  Modal.info({
    mask: { closable: true },
    closeIcon,
    closable: true,
    width: '360px',
    className: cx('custome-modal', className),
    ...rest,
  });

CustomModal.info = info;

export default CustomModal;
