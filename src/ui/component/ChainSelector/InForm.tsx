import React, {
  InsHTMLAttributes,
  PropsWithRef,
  useEffect,
  useImperativeHandle,
  useMemo,
} from 'react';
import clsx from 'clsx';
import { CHAINS_ENUM } from '@/types/chain';

import { useState } from 'react';
import { SelectChainListProps } from '@/ui/component/ChainSelector/components/SelectChainList';
import ChainSelectorModal from '@/ui/component/ChainSelector/Modal';
import ChainIcon from '@/ui/component/ChainIcon';
import { ReactComponent as RcImgArrowDownCC } from '@/ui/assets/swap/arrow-down-cc.svg';
import { useWallet } from '@/ui/utils';
import { findChain } from '@/utils/chain';
import { useTranslation } from 'react-i18next';
import { DrawerProps, Modal, Skeleton } from 'antd';
import { TDisableCheckChainFn } from './components/SelectChainItem';
import { RiskWarningTitle } from '../RiskWarningTitle';
import { useDocumentClass } from '@/ui/hooks/useDocumentClass';
import { cn } from '@/ui/utils/cn';
import styles from './InForm.module.css';

export const ChainRender = ({
  chain,
  readonly,
  className,
  arrowDownComponent,
  bridge,
  swap,
  loading,
  ...other
}: {
  chain?: CHAINS_ENUM;
  readonly: boolean;
  arrowDownComponent?: React.ReactNode;
  bridge?: boolean;
  loading?: boolean;
  swap?: boolean;
} & InsHTMLAttributes<HTMLDivElement>) => {
  const wallet = useWallet();
  const { t } = useTranslation();
  const chainInfo = useMemo(() => {
    return findChain({ enum: chain });
  }, [chain]);
  const [customRPC, setCustomRPC] = useState('');
  const getCustomRPC = async () => {
    if (!chain) {
      setCustomRPC('');
      return;
    }
    const rpc = await wallet.getCustomRpcByChain(chain);
    setCustomRPC(rpc?.enable ? rpc.url : '');
  };
  useEffect(() => {
    getCustomRPC();
  }, [chain]);

  return (
    <div
      className={cn(
        styles.chainWrapper,
        {
          'cursor-default hover:bg-r-neutral-bg-2': readonly,
          bridge,
          swap,
        },
        className
      )}
      {...other}
    >
      {loading ? (
        <>
          <Skeleton.Avatar
            className="bg-r-neutral-card2 w-[18px] h-[18px] rounded-full"
            size={18}
          />
          <Skeleton.Input
            classNames={{
              root: 'bg-r-neutral-card2 w-[94px] h-[18px] rounded-[2px]',
              content: 'bg-r-neutral-card2 w-[94px] h-[18px] rounded-[2px]',
            }}
          />
        </>
      ) : (
        <>
          {chain && (
            <ChainIcon
              chain={chain}
              customRPC={customRPC}
              size={'small'}
              innerClassName={clsx(
                bridge && 'w-[16px] h-[16px]',
                swap && 'w-[18px] h-[18px]'
              )}
              showCustomRPCToolTip
              tooltipProps={{
                open: swap || bridge ? false : undefined,
              }}
            />
          )}
          <span className={clsx('name')}>
            {chainInfo?.name || t('page.bridge.Select')}
          </span>
        </>
      )}
      {/* {!readonly && <img className="down" src={ImgArrowDown} alt="" />} */}
      {!readonly &&
        (arrowDownComponent ? (
          arrowDownComponent
        ) : (
          <RcImgArrowDownCC className="down" viewBox="0 0 16 16" />
        ))}
    </div>
  );
};

interface ChainSelectorProps {
  value?: CHAINS_ENUM;
  onChange?(value: CHAINS_ENUM): void;
  readonly?: boolean;
  showModal?: boolean;
  direction?: 'top' | 'bottom';
  supportChains?: SelectChainListProps['supportChains'];
  disabledTips?: SelectChainListProps['disabledTips'];
  title?: React.ReactNode;
  chainRenderClassName?: string;
  arrowDownComponent?: React.ReactNode;
  bridge?: boolean;
  hideTestnetTab?: boolean;
  excludeChains?: CHAINS_ENUM[];
  drawerHeight?: number;
  showClosableIcon?: boolean;
  swap?: boolean;
  getContainer?: DrawerProps['getContainer'];
  disableChainCheck?: TDisableCheckChainFn;
  loading?: boolean;
  zIndex?: number;
}

export type ChainSelectorRef = {
  toggleShow: (show: boolean) => void;
};
const ChainSelectorInForm = React.forwardRef<
  ChainSelectorRef,
  ChainSelectorProps
>(
  (
    {
      value,
      onChange,
      readonly = false,
      showModal = false,
      disabledTips,
      disableChainCheck,
      title,
      supportChains,
      chainRenderClassName,
      arrowDownComponent,
      bridge,
      hideTestnetTab = false,
      excludeChains,
      drawerHeight,
      showClosableIcon,
      swap,
      loading,
      getContainer,
      zIndex,
    },
    ref
  ) => {
    const [showSelectorModal, setShowSelectorModal] = useState(showModal);
    useDocumentClass(styles.globalActive);

    const { t } = useTranslation();
    const handleClickSelector = () => {
      if (readonly) return;
      setShowSelectorModal(true);
    };

    const handleCancel = () => {
      if (readonly) return;
      setShowSelectorModal(false);
    };

    const handleChange = (value: CHAINS_ENUM) => {
      if (readonly) return;
      onChange && onChange(value);
      setShowSelectorModal(false);
    };
    const checkBeforeConfirm = (value: CHAINS_ENUM) => {
      if (readonly) return;
      const chainServerId = findChain({ enum: value })?.serverId;
      if (chainServerId) {
        const { disable, reason } = disableChainCheck?.(chainServerId) || {};
        if (disable) {
          Modal.confirm({
            width: 340,
            closable: true,
            closeIcon: <></>,
            centered: true,
            className: 'chain-selector-disable-item-tips',
            title: <RiskWarningTitle />,
            content: reason,
            okText: t('global.proceedButton'),
            cancelText: t('global.cancelButton'),
            cancelButtonProps: {
              ghost: true,
              className: 'text-r-blue-default border-r-blue-default',
            },
            onOk() {
              handleChange(value);
            },
          });
          return;
        }
      }
      handleChange(value);
    };

    useImperativeHandle(ref, () => ({
      toggleShow: (show: boolean) => {
        setShowSelectorModal(show);
      },
    }));

    return (
      <>
        <ChainRender
          chain={value}
          onClick={handleClickSelector}
          readonly={readonly}
          className={chainRenderClassName}
          arrowDownComponent={arrowDownComponent}
          bridge={bridge}
          swap={swap}
          loading={loading}
        />
        {!readonly && (
          <ChainSelectorModal
            height={drawerHeight}
            excludeChains={excludeChains}
            hideTestnetTab={hideTestnetTab}
            value={value}
            visible={showSelectorModal}
            onChange={checkBeforeConfirm}
            onCancel={handleCancel}
            supportChains={supportChains}
            disabledTips={disabledTips}
            disableChainCheck={disableChainCheck}
            title={title}
            showClosableIcon={showClosableIcon}
            showRPCStatus
            getContainer={getContainer}
            zIndex={zIndex}
          />
        )}
      </>
    );
  }
);

export default ChainSelectorInForm;
