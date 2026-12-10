import React, { useMemo, ReactNode, useState, useEffect } from 'react';
import { message, Tooltip } from 'antd';
import { useTranslation } from 'react-i18next';
import { Chain, TokenItem } from 'background/service/openapi';
import AddressMemo from './AddressMemo';
import userDataDrawer from './UserListDrawer';
import { isSameAddress, useHover, useWallet } from 'ui/utils';
import { formatTimeSpanToMinutes, getTimeSpan } from 'ui/utils/time';
import { useSecurityEngineStore } from '@/ui/state/securityEngine';
import { formatUsdValue, formatAmount } from 'ui/utils/number';
import LogoWithText from './LogoWithText';
import { ellipsis } from '@/ui/utils/address';
import { ellipsisTokenSymbol, getTokenSymbol } from 'ui/utils/token';
import { openInTab } from '@/ui/utils';
import IconEdit from 'ui/assets/editpen.svg';
import IconSuccess from 'ui/assets/success.svg';
import IconScam from 'ui/assets/sign/tx/token-scam.svg';
import IconFake from 'ui/assets/sign/tx/token-fake.svg';
import { ReactComponent as IconAddressCopy } from 'ui/assets/icon-copy-cc.svg';
import { ReactComponent as IconExternal } from 'ui/assets/icon-share-currentcolor.svg';
import { ReactComponent as IconArrowRight } from 'ui/assets/sign/arrow-right-lite.svg';
import AccountAlias from '../../AccountAlias';
import { getAddressScanLink } from '@/utils';
import { findChain } from '@/utils/chain';
import clsx from 'clsx';
import { copyAddress } from '@/ui/utils/clipboard';
import { useSignStore } from '@/ui/state/sign';
import styles from './Values.module.css';
import { APPROVAL_TOOLTIP_ALIGN } from '@/ui/views/Approval/components/tooltipAlign';
import { getParentPopupContainer } from '@/ui/utils/popupContainer';

const Boolean = ({ value }: { value: boolean }) => {
  return <>{value ? 'Yes' : 'No'}</>;
};

const TokenAmount = ({
  value,
  hasTitle = true,
}: {
  value: string | number;
  hasTitle?: boolean;
}) => {
  return (
    <div className={styles.tokenAmount} title={hasTitle ? String(value) : ''}>
      {formatAmount(value)}
    </div>
  );
};

const Percentage = ({ value }: { value: number }) => {
  return <>{(value * 100).toFixed(2)}%</>;
};

const USDValue = ({ value }: { value: number | string }) => {
  return <Text>{formatUsdValue(value)}</Text>;
};

const TimeSpan = ({
  value,
  to = Date.now(),
}: {
  value: number | null;
  to?: number;
}) => {
  const timeSpan = useMemo(() => {
    const from = value;
    if (!from) return '-';
    const timeDiff = Math.floor(to / 1000) - from;
    if (timeDiff < 0) {
      return 'just now';
    }

    const { d, h, m } = getTimeSpan(timeDiff);
    if (d > 0) {
      return `${d} day${d > 1 ? 's' : ''} ago`;
    }
    if (h > 0) {
      return `${h} hour${h > 1 ? 's' : ''} ago`;
    }
    if (m > 1) {
      return `${m} minutes ago`;
    }
    return '1 minute ago';
  }, [value, to]);
  return <>{timeSpan}</>;
};

const TimeSpanFuture = ({
  from = Math.floor(Date.now() / 1000),
  to,
  showMinutes = false,
}: {
  from?: number;
  to: number;
  showMinutes?: boolean;
}) => {
  const timeSpan = useMemo(() => {
    if (!to) return '-';
    const timeDiff = to - from;

    if (timeDiff < 0) {
      return 'just now';
    }

    const { d, h, m } = getTimeSpan(timeDiff);
    if (d >= 365000) {
      return 'Forever';
    }
    if (showMinutes) {
      return formatTimeSpanToMinutes({ d, h, m });
    }
    if (d > 0) {
      return `${d} day${d > 1 ? 's' : ''}`;
    }
    if (h > 0) {
      return `${h} hour${h > 1 ? 's' : ''}`;
    }
    if (m > 1) {
      return `${m} minutes`;
    }
    return '1 minute';
  }, [from, showMinutes, to]);
  return <>{timeSpan}</>;
};

const AddressMark = ({
  onWhitelist,
  onBlacklist,
  address,
  chain,
  isContract = false,
  onChange,
}: {
  onWhitelist: boolean;
  onBlacklist: boolean;
  address: string;
  chain?: Chain;
  isContract?: boolean;
  onChange(): void;
}) => {
  const chainId = chain?.serverId;
  const wallet = useWallet();
  const initSecurityEngine = useSecurityEngineStore((state) => state.init);
  const { t } = useTranslation();
  const handleEditMark = () => {
    userDataDrawer({
      address: address,
      chain,
      onWhitelist,
      onBlacklist,
      async onChange(data) {
        if (data.onWhitelist && !onWhitelist) {
          if (isContract && chainId) {
            await wallet.addContractWhitelist({
              address,
              chainId,
            });
          } else {
            await wallet.addAddressWhitelist(address);
          }
          message.success({
            duration: 3,
            icon: <i />,
            content: (
              <div>
                <div className="flex gap-4">
                  <img src={IconSuccess} alt="" />
                  <div className="text-white">Mark as "Trusted"</div>
                </div>
              </div>
            ),
          });
        }
        if (data.onBlacklist && !onBlacklist) {
          if (isContract && chainId) {
            await wallet.addContractBlacklist({
              address,
              chainId,
            });
          } else {
            await wallet.addAddressBlacklist(address);
          }
          message.success({
            duration: 3,
            icon: <i />,
            content: (
              <div>
                <div className="flex gap-4">
                  <img src={IconSuccess} alt="" />
                  <div className="text-white">Mark as "Blocked"</div>
                </div>
              </div>
            ),
          });
        }
        if (
          !data.onBlacklist &&
          !data.onWhitelist &&
          (onBlacklist || onWhitelist)
        ) {
          if (isContract && chainId) {
            await wallet.removeContractBlacklist({
              address,
              chainId,
            });
            await wallet.removeContractWhitelist({
              address,
              chainId,
            });
          } else {
            await wallet.removeAddressBlacklist(address);
            await wallet.removeAddressWhitelist(address);
          }
          message.success({
            duration: 3,
            icon: <i />,
            content: (
              <div>
                <div className="flex gap-4">
                  <img src={IconSuccess} alt="" />
                  <div className="text-white">
                    {t('page.signTx.markRemoved')}
                  </div>
                </div>
              </div>
            ),
          });
        }
        initSecurityEngine();
        onChange();
      },
    });
  };
  return (
    <div className={styles.addressMark} onClick={handleEditMark}>
      <span className="mr-6">
        {onWhitelist && t('page.signTx.trusted')}
        {onBlacklist && t('page.signTx.blocked')}
        {!onBlacklist && !onWhitelist && t('page.signTx.noMark')}
      </span>
      <img src={IconEdit} className="icon-edit-alias icon" />
    </div>
  );
};

const Protocol = ({
  value,
  logoSize,
  textStyle,
}: {
  value?: { name: string; logo_url: string } | null;
  logoSize?: number;
  textStyle?: React.CSSProperties;
}) => {
  return (
    <>
      {value ? (
        <LogoWithText
          logo={value.logo_url}
          text={value.name}
          logoRadius="100%"
          logoSize={logoSize}
          textStyle={textStyle}
        />
      ) : (
        '-'
      )}
    </>
  );
};

const TokenLabel = ({
  isScam,
  isFake,
}: {
  isScam: boolean;
  isFake: boolean;
}) => {
  const { t } = useTranslation();
  return (
    <div
      className={clsx('flex gap-4 shrink-0 relative', {
        'ml-4': isScam || isFake,
      })}
    >
      {isFake && (
        <Tooltip
          getPopupContainer={getParentPopupContainer}
          align={APPROVAL_TOOLTIP_ALIGN}
          classNames={{ root: 'w-[max-content]' }}
          title={t('page.signTx.fakeTokenAlert')}
        >
          <img src={IconFake} className="icon icon-fake w-12" />
        </Tooltip>
      )}
      {isScam && (
        <Tooltip
          getPopupContainer={getParentPopupContainer}
          align={APPROVAL_TOOLTIP_ALIGN}
          classNames={{ root: 'w-[max-content]' }}
          title={t('page.signTx.scamTokenAlert')}
        >
          <img src={IconScam} className="icon icon-scam w-14" />
        </Tooltip>
      )}
    </div>
  );
};

const Address = ({
  address,
  chain,
  iconWidth = '14px',
  hasHover = false,
  id,
}: {
  address: string;
  chain?: Chain;
  iconWidth?: string;
  hasHover?: boolean;
  id?: string;
}) => {
  return (
    <div className={clsx(styles.address, 'value-address relative')}>
      <Tooltip
        getPopupContainer={getParentPopupContainer}
        align={APPROVAL_TOOLTIP_ALIGN}
        title={address}
        classNames={{ root: 'w-[max-content]' }}
      >
        <div className="address-box" id={id}>
          {ellipsis(address)}
          <IconArrowRight className="icon-arrow-right" />
        </div>
      </Tooltip>
    </div>
  );
};

const AddressWithCopy = ({
  address,
  chain,
  iconWidth = '14px',
  hasHover = false,
  id,
}: {
  address: string;
  chain?: Chain;
  iconWidth?: string;
  hasHover?: boolean;
  id?: string;
}) => {
  const handleClickContractId = (e) => {
    e.stopPropagation();
    if (!chain) return;
    openInTab(getAddressScanLink(chain.scanLink, address), false);
  };
  const handleCopyContractAddress = (e) => {
    e.stopPropagation();
    copyAddress(address);
  };
  const [isHoverToolbar, hoverToolbarProps] = useHover();

  return (
    <div className={clsx(styles.address, 'value-address relative')} id={id}>
      <Tooltip
        getPopupContainer={getParentPopupContainer}
        align={APPROVAL_TOOLTIP_ALIGN}
        title={address}
        classNames={{ root: 'w-[max-content]' }}
      >
        <span
          className={clsx({
            'cursor-pointer group-hover:underline hover:text-r-blue-default':
              hasHover && !isHoverToolbar,
          })}
        >
          {ellipsis(address)}
        </span>
      </Tooltip>
      <div className="flex items-center" {...hoverToolbarProps}>
        {chain && (
          <IconExternal
            onClick={handleClickContractId}
            width={iconWidth}
            height={iconWidth}
            className="ml-6 cursor-pointer text-r-neutral-foot hover:text-r-blue-default"
          />
        )}
        <IconAddressCopy
          onClick={handleCopyContractAddress}
          width={iconWidth}
          height={iconWidth}
          className="ml-6 cursor-pointer icon-copy text-r-neutral-foot hover:text-r-blue-default"
        />
      </div>
    </div>
  );
};

const Text = ({ children }: { children: ReactNode }) => {
  return (
    <div className="overflow-hidden text-ellipsis whitespace-nowrap">
      {children}
    </div>
  );
};

const DisplayChain = ({ chainServerId }: { chainServerId: string }) => {
  const chain = useMemo(() => {
    return findChain({
      serverId: chainServerId,
    });
  }, [chainServerId]);
  if (!chain) return null;
  return (
    <span className="flex items-center">
      on {chain.name} <img src={chain.logo} className="ml-4 w-14 h-14" />
    </span>
  );
};

const Interacted = ({ value }: { value: boolean }) => {
  const { t } = useTranslation();
  return (
    <span className="flex">
      {value ? <>{t('page.signTx.yes')}</> : <>{t('page.signTx.no')}</>}
    </span>
  );
};

const Transacted = ({ value }: { value: boolean }) => {
  const { t } = useTranslation();
  return (
    <span className="flex">
      {value ? <>{t('page.signTx.yes')}</> : <>{t('page.signTx.no')}</>}
    </span>
  );
};

const TokenSymbol = ({
  token,
  disableHover,
}: {
  token: TokenItem;
  disableHover?: boolean;
}) => {
  const openTokenDetailPopup = useSignStore(
    (state) => state.openTokenDetailPopup
  );
  const handleClickTokenSymbol = () => {
    openTokenDetailPopup(token);
  };
  return (
    <span
      className={clsx(
        'hover:text-r-blue-default cursor-pointer',
        !disableHover && 'group-hover:underline'
      )}
      onClick={handleClickTokenSymbol}
      title={getTokenSymbol(token)}
    >
      {ellipsisTokenSymbol(getTokenSymbol(token))}
    </span>
  );
};

const KnownAddress = ({ address }: { address: string }) => {
  const wallet = useWallet();
  const [hasAddress, setHasAddress] = useState(false);
  const [inWhitelist, setInWhitelist] = useState(false);
  const { t } = useTranslation();

  const handleAddressChange = async (addr: string) => {
    const res = await wallet.hasAddress(addr);
    const whitelist = await wallet.getWhitelist();
    setInWhitelist(!!whitelist.find((item) => isSameAddress(item, addr)));
    setHasAddress(res);
  };

  useEffect(() => {
    handleAddressChange(address);
  }, [address]);

  if (!hasAddress) return null;

  return (
    <span className="text-13">
      {inWhitelist
        ? t('page.connect.onYourWhitelist')
        : t('page.signTx.importedAddress')}
    </span>
  );
};

export {
  Boolean,
  TokenAmount,
  Percentage,
  AddressMemo,
  AddressMark,
  USDValue,
  TimeSpan,
  TimeSpanFuture,
  Protocol,
  TokenLabel,
  Address,
  Text,
  DisplayChain,
  Interacted,
  Transacted,
  TokenSymbol,
  AccountAlias,
  KnownAddress,
  AddressWithCopy,
};
