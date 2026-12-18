import { useWallet } from '@/ui/utils';
import { message } from 'antd';
import React from 'react';
import { Account, AccountList, Props as AccountListProps } from './AccountList';
import { MAX_ACCOUNT_COUNT, SettingData } from './AdvancedSettings';
import { HDPathType } from './HDPathTypeButton';
import { HDManagerStateContext } from './utils';
import { useImportMnemonicsStore } from '@/ui/state/importMnemonics';
import { KEYRING_CLASS } from '@/constant';

interface Props extends AccountListProps {
  setting: SettingData;
}
const MAX_STEP_COUNT = 5;
const MAX_STEP_COUNT_TREZOR = 50;

const getMessageContentFromError = (error: unknown): React.ReactNode => {
  const toRenderableContent = (value: unknown): React.ReactNode | undefined => {
    if (React.isValidElement(value)) {
      return value;
    }

    if (typeof value === 'string' || typeof value === 'number') {
      return String(value);
    }

    if (value && typeof value === 'object' && 'content' in value) {
      return toRenderableContent(value.content);
    }

    return undefined;
  };

  const errorMessage =
    error && typeof error === 'object' && 'message' in error
      ? toRenderableContent(error.message)
      : undefined;

  return toRenderableContent(error) ?? errorMessage ?? 'Unknown error';
};

export const AddressesInHD: React.FC<Props> = ({ setting, ...props }) => {
  const [accountList, setAccountList] = React.useState<Account[]>([]);
  const wallet = useWallet();
  const [loading, setLoading] = React.useState(true);
  const stoppedRef = React.useRef(true);
  const startNoRef = React.useRef(setting.startNo);
  const typeRef = React.useRef(setting.type);
  const exitRef = React.useRef(false);
  const { createTask, keyringId, keyring } = React.useContext(
    HDManagerStateContext
  );
  const maxCountRef = React.useRef(MAX_ACCOUNT_COUNT);
  const maxStepCount =
    keyring === KEYRING_CLASS.HARDWARE.TREZOR
      ? MAX_STEP_COUNT_TREZOR
      : MAX_STEP_COUNT;

  const runGetAccounts = React.useCallback(async () => {
    setAccountList([]);
    asyncGetAccounts();
  }, []);

  const asyncGetAccounts = React.useCallback(async () => {
    stoppedRef.current = false;
    setLoading(true);
    const start = startNoRef.current;
    const index = start - 1;
    let i = index;
    const oneByOne =
      (typeRef.current === HDPathType.LedgerLive &&
        keyring === KEYRING_CLASS.HARDWARE.LEDGER) ||
      keyring === KEYRING_CLASS.HARDWARE.IMKEY;

    try {
      if (exitRef.current) {
        return;
      }
      await createTask(() =>
        wallet.requestKeyring(keyring, 'unlock', keyringId, null, true)
      );
      maxCountRef.current =
        (await createTask(() =>
          wallet.requestKeyring(keyring, 'getMaxAccountLimit', keyringId, null)
        )) ?? MAX_ACCOUNT_COUNT;
      for (i = index; i < index + maxCountRef.current; ) {
        if (stoppedRef.current) {
          break;
        }
        const accounts = (await createTask(() => {
          if (keyring === KEYRING_CLASS.MNEMONIC) {
            return useImportMnemonicsStore.getState().getAccounts({
              start: i,
              end: i + maxStepCount,
            });
          }
          return wallet.requestKeyring(
            keyring,
            'getAddresses',
            keyringId,
            i,
            i + (oneByOne ? 1 : maxStepCount)
          );
        })) as Account[];

        const accountsWithAliasName = await Promise.all(
          accounts.map(async (account) => {
            const aliasName = await wallet.getAlianName(account.address);
            account.aliasName = aliasName;
            return account;
          })
        );

        if (exitRef.current) {
          return;
        }
        setAccountList((prev) => [...prev, ...accountsWithAliasName]);
        setLoading(false);

        // only ledger live need to fetch one by one
        if (oneByOne) {
          i++;
        } else {
          i += maxStepCount;
        }
      }
    } catch (e) {
      if (!exitRef.current) {
        message.error({
          content: getMessageContentFromError(e),
          key: 'ledger-error',
        });
        exitRef.current = true;
      }
    }
    // stopped by a settings change (not by reaching the end): restart.
    // Comparing `i` with the limit misses when the limit is not a multiple of
    // the step (e.g. a QR keyring in pubkey mode holding one account): `i`
    // steps past it and the list restarts for ever.
    const stoppedManually = stoppedRef.current;
    stoppedRef.current = true;
    if (exitRef.current) {
      return;
    }
    if (stoppedManually) {
      runGetAccounts();
    }
  }, [createTask, keyring, keyringId, maxStepCount, runGetAccounts, wallet]);

  React.useEffect(() => {
    const { type, startNo } = setting;
    typeRef.current = type;
    startNoRef.current = startNo;

    if (type) {
      if (stoppedRef.current) {
        runGetAccounts();
      } else {
        stoppedRef.current = true;
        setLoading(true);
      }
    }
  }, [setting]);

  React.useEffect(() => {
    return () => {
      exitRef.current = true;
      stoppedRef.current = true;
    };
  }, []);

  const fullData = React.useMemo(() => {
    const newData = [...(accountList ?? [])];
    let lastIndex = newData[newData.length - 1]?.index ?? 0;

    for (let i = newData.length; i < maxCountRef.current; i++) {
      newData.push({
        address: '',
        index: ++lastIndex,
      });
    }
    return newData;
  }, [accountList]);

  return (
    <AccountList
      data={fullData}
      {...props}
      loading={props.loading || loading}
    ></AccountList>
  );
};
