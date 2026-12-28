import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Card } from '@/ui/component/NewUserImport';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import { Button, InputRef } from 'antd';
import clsx from 'clsx';
import { ReactComponent as RcIconChecked } from '@/ui/assets/new-user-import/check.svg';
import { ReactComponent as RcIconExternalCC } from '@/ui/assets/new-user-import/external-cc.svg';

import { isSameAddress, useAlias, useWallet } from '@/ui/utils';
import { ellipsisAddress } from '@/ui/utils/address';
import { Account } from '@/background/service/preference';
import { useNewUserGuideStore } from './hooks/useNewUserGuideStore';
import { BRAND_ALIAN_TYPE_TEXT, KEYRING_CLASS, KEYRING_TYPE } from '@/constant';
import {
  useDocumentVisibility,
  useMemoizedFn,
  useRequest,
  useClickAway,
} from 'ahooks';
import { GnosisChainList } from './GnosisChainList';
import {
  AccountItemAddress,
  AccountItemInput,
  AccountItemInputWrapper,
  AccountItemWrapper,
} from './AccountItem';
import { findChain } from '@/utils/chain';
import { Chain } from '@/types/chain';
import browser from 'webextension-polyfill';
import { PinGuideTips } from './PinGuideTips';
import styles from './Success.module.css';

const AccountItem = ({
  account,
  autoFocus,
}: {
  account: Account;
  autoFocus?: boolean;
}) => {
  const [name, updateAlias] = useAlias(account.address);
  const [localName, setLocalName] = useState(name || '');
  const [defaultName] = useState(name || '');
  const ref = useRef<InputRef>(null);
  const updateRef = useRef(null);
  const init = useRef(false);
  const wallet = useWallet();

  const update = React.useCallback(() => {
    updateAlias(localName.trim() ? localName : defaultName);
  }, [defaultName, localName, updateAlias]);

  useClickAway(
    () => {
      if (init.current) {
        update();
      }
    },
    updateRef,
    ['mousedown', 'touchstart']
  );

  useEffect(() => {
    if (name && !localName && !init.current) {
      init.current = true;
      setLocalName(name);
    }
  }, [localName, name]);

  useLayoutEffect(() => {
    if (autoFocus) {
      ref.current?.focus();
    }
  }, [autoFocus]);

  useEffect(() => {
    wallet.uninstalledSyncStatus();
  }, [wallet]);

  return (
    <AccountItemWrapper>
      <AccountItemInputWrapper ref={updateRef}>
        <AccountItemInput
          ref={ref}
          autoComplete="false"
          autoCorrect="false"
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              update();
            }
          }}
          value={localName}
          onChange={(event) => {
            setLocalName(event.target.value);
          }}
        />
      </AccountItemInputWrapper>
      <AccountItemAddress>
        {ellipsisAddress(account.address)}
      </AccountItemAddress>
    </AccountItemWrapper>
  );
};

export const ImportOrCreatedSuccess = () => {
  const navigate = useNavigate();
  const wallet = useWallet();

  const { store } = useNewUserGuideStore();

  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const created = searchParams.get('isCreated');
  const hd = searchParams.get('hd') ?? undefined;
  const keyringId = searchParams.get('keyringId') ?? undefined;
  const brand = searchParams.get('brand');

  const isCreated = React.useMemo(() => created === 'true', [created]);

  const isSeedPhrase = React.useMemo(() => hd === KEYRING_CLASS.MNEMONIC, [hd]);

  const documentVisibility = useDocumentVisibility();

  const { data: accountsData, error: accountsError } = useRequest(
    async () => {
      if (documentVisibility === 'visible') {
        const accounts = await wallet.getAllVisibleAccountsArray();
        if (hd !== KEYRING_CLASS.MNEMONIC) {
          return accounts;
        }
        const addresses = await wallet.requestKeyring(
          KEYRING_TYPE.HdKeyring,
          'getAccounts',
          Number(keyringId) ?? null
        );
        if (!addresses.length) {
          return accounts;
        }
        return accounts.filter((account) =>
          addresses.some((addr) => isSameAddress(addr, account.address))
        );
      }
      return [];
    },
    { refreshDeps: [documentVisibility, keyringId] }
  );
  const accounts = accountsError ? undefined : accountsData;

  // const { value: allAccounts } = useAsync(
  //   wallet.getAllVisibleAccountsArray,
  //   []
  // );

  // const isNewUserImport = React.useMemo(() => {
  //   return allAccounts?.length === 1;
  // }, [!!allAccounts?.length]);

  const getStarted = React.useCallback(async () => {
    // window.close();
    try {
      await browser.action.openPopup();
    } catch (e) {
      console.error('open popup failed', e);
    }
    // if (isNewUserImport) {
    //   history.push({
    //     pathname: '/new-user/ready',
    //   });
    // } else {
    //   window.close();
    // }
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // 如果焦点在输入框或可编辑元素上，不触发 getStarted
      const target = e.target as HTMLElement;
      const isInputElement =
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable;

      if (e.key === 'Enter' && !isInputElement) {
        getStarted();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [getStarted]);

  const addMoreAddr = () => {
    const oBrand = brand !== 'null' ? brand : undefined;

    window.open(
      './index.html#/import/select-address' +
        `?hd=${hd}&keyringId=${keyringId}&isNewUserImport=true&noRedirect=true${
          oBrand ? '&brand=' + oBrand : ''
        }`,
      '_blank'
    );
  };

  const handleBackup = useMemoizedFn(() => {
    navigate(`/new-user/backup-seed-phrase?address=${accounts?.[0]?.address}`);
  });

  const closeConnect = React.useCallback(() => {
    if (store.clearKeyringId) {
      // Given a keyringId, requestKeyring finds the keyring by id and never
      // reads the type, so this still cleans up when `hd` is missing.
      wallet.requestKeyring(
        hd as string,
        'cleanUp',
        store.clearKeyringId,
        true
      );
    }
  }, [hd, store.clearKeyringId, wallet]);

  useEffect(() => {
    window.addEventListener('beforeunload', () => {
      closeConnect();
    });
    return () => {
      closeConnect();
    };
  }, []);

  const { data: chainList } = useRequest(
    async () => {
      const account = accounts?.[0];
      if (!account) {
        return;
      }
      if (account?.type === KEYRING_TYPE.GnosisKeyring) {
        const networks = await wallet.getGnosisNetworkIds(account.address);
        return networks
          .map((networkId) => {
            return findChain({
              networkId,
            }) as Chain;
          })
          .filter((item) => !!item);
      }
    },
    {
      refreshDeps: [accounts?.[0]],
    }
  );

  const addMore = !!accounts && accounts?.filter((e) => e.address).length > 1;

  return (
    <>
      <Card className="flex flex-col pt-[40px]">
        <RcIconChecked
          className="w-[40px] h-[40px] mb-[16px] mx-auto"
          viewBox="0 0 16 16"
        />

        <div className="text-[24px] leading-[29px] font-medium text-r-neutral-title1 text-center">
          {isCreated && !addMore
            ? t('page.newAddress.newSeedPhraseCreated')
            : addMore
              ? t('page.newAddress.addressAddedCount', {
                  count: accounts.filter((e) => e.address).length,
                })
              : t('page.newAddress.addressImported')}
        </div>

        <div className="text-center text-[15px] leading-[18px] text-r-neutral-foot mt-[8px]">
          {t('page.newUserImport.successful.desc')}
        </div>

        <div
          className={clsx(
            styles.scrollBarDiv,
            'flex flex-col gap-20 pt-24 overflow-y-scroll max-h-[324px] mb-20'
          )}
        >
          {accounts?.map((account, index) => {
            if (!account?.address) {
              return null;
            }
            return (
              <AccountItem
                key={account.address}
                account={account}
                autoFocus={index === 0}
              />
            );
          })}
          <GnosisChainList chainList={chainList} className="mt-[-4px]" />
        </div>

        <Button
          onClick={getStarted}
          block
          type="primary"
          className={clsx(
            'mt-auto h-[52px] shadow-none rounded-[8px]',
            'text-[15px] leading-[18px] font-medium'
          )}
        >
          {t('page.newUserImport.successful.openWallet')}
        </Button>

        {hd ? (
          isCreated && isSeedPhrase && store.seedPhrase ? (
            <Button
              size="large"
              ghost
              onClick={handleBackup}
              className={clsx(
                'mt-12',
                'h-[52px] shadow-none rounded-[8px]',
                'text-r-blue-default',
                'border-r-blue-default',
                'hover:bg-r-blue-light-1 active:bg-r-neutral-black/10',
                'before:content-none'
              )}
            >
              {t('page.newUserImport.successful.backupSeedPhrase')}
            </Button>
          ) : (
            <div
              onClick={addMoreAddr}
              className="flex items-center justify-center gap-2 text-[13px] leading-[16px] text-r-neutral-foot mt-[16px] cursor-pointer"
            >
              {isSeedPhrase ? (
                <span>{t('page.newUserImport.successful.addMoreAddr')}</span>
              ) : (
                <span>
                  {t('page.newUserImport.successful.addMoreFrom', {
                    name: brand || BRAND_ALIAN_TYPE_TEXT[hd] || hd,
                  })}
                </span>
              )}
              <RcIconExternalCC className="w-20 h-20" viewBox="0 0 16 17" />
            </div>
          )
        ) : null}
      </Card>
      <PinGuideTips />
    </>
  );
};
