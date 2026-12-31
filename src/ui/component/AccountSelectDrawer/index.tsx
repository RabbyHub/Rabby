import React, { useState, useEffect, useMemo } from 'react';
import { Drawer, Button, DrawerProps } from 'antd';
import BN from 'bignumber.js';
import { useTranslation } from 'react-i18next';
import FieldCheckbox from 'ui/component/FieldCheckbox';
import AddressViewer from 'ui/component/AddressViewer';
import { Account } from 'background/service/preference';
import { pickKeyringThemeIcon } from '@/utils/account';
import { useWallet, isSameAddress, formatTokenAmount } from 'ui/utils';
import { useThemeMode } from '@/ui/hooks/usePreference';
import { KEYRING_TYPE, WALLET_BRAND_CONTENT } from 'consts';
import './style.css';
import { CommonSignal } from '../ConnectStatus/CommonSignal';
import { useWalletConnectIcon } from '../WalletConnect/useWalletConnectIcon';
import { findChain } from '@/utils/chain';
import { ReactComponent as RcIconEmpty } from '@/ui/assets/empty-cc.svg';
import clsx from 'clsx';
import { sortBy } from 'lodash';
import { getTempoFeeTokenInfo, isTempoChain } from '@/utils/tempo';

interface AccountSelectDrawerProps {
  onChange(account: Account): void;
  onCancel(): void;
  title: string;
  visible: boolean;
  isLoading?: boolean;
  networkId: string;
  owners?: string[];
  getContainer?: DrawerProps['getContainer'];
}

interface AccountItemProps {
  account: Account;
  checked: boolean;
  onSelect(account: Account): void;
  networkId: string;
  className?: string;
  /** Classes for the address under the alias. */
  addressClassName?: string;
}

export const AccountItem = ({
  account,
  onSelect,
  checked,
  networkId,
  className,
  addressClassName,
}: AccountItemProps) => {
  const [alianName, setAlianName] = useState('');
  const [nativeTokenBalance, setNativeTokenBalance] = useState<null | string>(
    null
  );
  const [nativeTokenSymbol, setNativeTokenSymbol] = useState('ETH');
  const wallet = useWallet();

  const init = async (networkId) => {
    const name = (await wallet.getAlianName(account.address))!;

    const chain = findChain({
      id: +networkId,
    });
    if (!chain) {
      return;
    }
    setNativeTokenSymbol(chain.nativeTokenSymbol);
    setAlianName(name);
  };

  const fetchNativeTokenBalance = async () => {
    const chain = findChain({
      id: +networkId,
    });
    if (!chain) {
      return;
    }
    if (isTempoChain(chain.serverId)) {
      const feeToken = await getTempoFeeTokenInfo({
        wallet,
        userAddress: account.address,
        chainServerId: chain.serverId,
      });
      setNativeTokenSymbol(feeToken.symbol);
      setNativeTokenBalance(
        new BN(feeToken.rawBalanceHex || 0)
          .div(new BN(10).pow(feeToken.decimals))
          .toFixed()
      );
      return;
    }

    const balanceInWei = await wallet.requestETHRpc<any>(
      {
        method: 'eth_getBalance',
        params: [account.address, 'latest'],
      },
      chain.serverId,
      account
    );
    setNativeTokenBalance(
      new BN(balanceInWei)
        .div(new BN(10).pow(chain.nativeTokenDecimals || 18))
        .toFixed()
    );
  };

  useEffect(() => {
    if (checked && nativeTokenBalance === null) {
      fetchNativeTokenBalance();
    }
  }, [checked, nativeTokenBalance, networkId]);

  useEffect(() => {
    setNativeTokenBalance(null);
    init(networkId);
  }, [networkId, account.address]);

  const brandIcon = useWalletConnectIcon(account);

  const { isDarkTheme } = useThemeMode();

  const addressTypeIcon = useMemo(() => {
    const brandName = account.brandName;
    return (
      brandIcon ||
      pickKeyringThemeIcon(brandName as any, {
        needLightVersion: isDarkTheme,
      }) ||
      WALLET_BRAND_CONTENT?.[brandName]?.image
    );
  }, [account, brandIcon, isDarkTheme]);

  return (
    <FieldCheckbox
      // The list spaces its rows, so drop Field's gap between stacked Fields.
      className={clsx('item mt-0', className)}
      showCheckbox={!!account.type}
      onChange={(checked) => checked && onSelect(account)}
      checked={checked}
    >
      <div className="icon icon-keyring relative">
        <img width={24} height={24} src={addressTypeIcon} />
        <CommonSignal
          type={account.type}
          brandName={account.brandName}
          address={account.address}
          className="bottom-[2px] right-0"
        />
      </div>
      <div className="flex items-center w-full item-container">
        <div>
          <p className="alian-name">{alianName}</p>
          <AddressViewer
            address={account.address}
            showArrow={false}
            className={clsx('normal', addressClassName)}
          />
        </div>
        <div className="ml-auto flex-1 text-right min-w-0 text-12 text-r-neutral-body native-token-balance truncate">
          {nativeTokenBalance !== null &&
            `${formatTokenAmount(nativeTokenBalance)} ${nativeTokenSymbol}`}
        </div>
      </div>
    </FieldCheckbox>
  );
};

const AccountSelectDrawer = ({
  onChange,
  title,
  onCancel,
  visible,
  isLoading = false,
  networkId,
  owners,
  getContainer,
}: AccountSelectDrawerProps) => {
  const [checkedAccount, setCheckedAccount] = useState<Account | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const { t } = useTranslation();
  const wallet = useWallet();

  const init = async () => {
    const visibleAccounts: Account[] =
      await wallet.getAllVisibleAccountsArray();
    const result = sortBy(
      visibleAccounts.filter(
        (account) => account.type !== KEYRING_TYPE.GnosisKeyring
      ),
      (account) => {
        return owners?.find((address) =>
          isSameAddress(address, account.address)
        )
          ? -1
          : 1;
      },
      (account) => {
        if (account.type === KEYRING_TYPE.HdKeyring) {
          return 1;
        }
        if (account.type === KEYRING_TYPE.SimpleKeyring) {
          return 2;
        }
        return account.type === KEYRING_TYPE.WatchAddressKeyring ? 10 : 3;
      }
    );
    setAccounts(result);
  };

  const handleSelectAccount = (account: Account) => {
    setCheckedAccount(account);
  };

  useEffect(() => {
    init();
  }, [owners]);

  return (
    <Drawer
      size={440}
      rootClassName="account-select custom-popup is-support-darkmode"
      open={visible}
      placement="bottom"
      mask={{ closable: true }}
      onClose={onCancel}
      getContainer={getContainer}
    >
      <div className="title">{title}</div>
      <div className="list">
        {accounts.map((account) => (
          <AccountItem
            account={account}
            key={`${account.type}-${account.address}`}
            onSelect={handleSelectAccount}
            networkId={networkId}
            addressClassName="text-12 text-r-neutral-body"
            checked={
              checkedAccount
                ? isSameAddress(account.address, checkedAccount.address) &&
                  checkedAccount.brandName === account.brandName
                : false
            }
          />
        ))}
        {!accounts?.length ? (
          <div className="flex flex-col items-center justify-center h-full text-r-neutral-foot">
            <div className="w-[32px] h-[32px] mb-[16px]">
              <RcIconEmpty />
            </div>
            <div className="text-[14px] leading-[24px]">
              No available address
            </div>
          </div>
        ) : null}
      </div>
      <div className="footer">
        <Button
          onClick={onCancel}
          ghost
          className={clsx(
            'text-r-blue-default',
            'border-r-blue-default',
            'hover:bg-r-blue-light-1 active:bg-r-neutral-black/10',
            'disabled:bg-transparent disabled:opacity-40 disabled:hover:bg-transparent',
            'before:content-none'
          )}
        >
          {t('component.AccountSelectDrawer.btn.cancel')}
        </Button>

        <Button
          type="primary"
          onClick={() => checkedAccount && onChange(checkedAccount)}
          disabled={!checkedAccount}
          loading={isLoading}
        >
          {t('component.AccountSelectDrawer.btn.proceed')}
        </Button>
      </div>
    </Drawer>
  );
};

export default AccountSelectDrawer;
