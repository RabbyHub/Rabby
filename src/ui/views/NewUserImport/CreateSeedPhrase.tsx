import React from 'react';
import clsx from 'clsx';
import { useHistory } from 'react-router-dom';
import { Card } from '@/ui/component/NewUserImport';
import { ReactComponent as IconDotCC } from '@/ui/assets/new-user-import/dot-cc.svg';
import { Button, message } from 'antd';
import { useTranslation } from 'react-i18next';
import { useWallet } from '@/ui/utils';
import { useAsync } from 'react-use';
import { useNewUserGuideStore } from '@/ui/state/newUserGuide';
import { ReactComponent as RcIconTips } from '@/ui/assets/new-user-import/tips.svg';
import { PasswordCard } from './PasswordCard';
import { useMemoizedFn, useMount } from 'ahooks';
import { useImportMnemonicsStore } from '@/ui/state/importMnemonics';
import { KEYRING_CLASS } from '@/constant';

export const CreateSeedPhrase = () => {
  const { t } = useTranslation();

  const history = useHistory();

  const wallet = useWallet();

  const handleSubmit = useMemoizedFn(async (password: string) => {
    const {
      seedPhraseGeneration,
      setSeedPhrase,
    } = useNewUserGuideStore.getState();
    try {
      await wallet.boot(password);
      const seedPhrase = await wallet.generateMnemonic();
      await wallet.createKeyringWithMnemonics(seedPhrase, { hasBackup: false });
      const keyring = await wallet.getKeyringByMnemonic(seedPhrase, '');
      const stashKeyringId = await wallet.getMnemonicKeyRingIdFromPublicKey(
        keyring!.publicKey!
      );

      useImportMnemonicsStore.getState().switchKeyring({
        stashKeyringId: stashKeyringId as number,
      });

      const accounts = await useImportMnemonicsStore.getState().getAccounts({
        start: 0,
        end: 1,
      });

      await useImportMnemonicsStore
        .getState()
        .setSelectedAccounts([accounts[0].address]);
      await useImportMnemonicsStore
        .getState()
        .confirmAllImportingAccountsAsync();

      if (!setSeedPhrase(seedPhrase, '', seedPhraseGeneration)) return;

      history.push({
        pathname: '/new-user/success',
        search: `?hd=${
          KEYRING_CLASS.MNEMONIC
        }&keyringId=${stashKeyringId}&isCreated=${true}`,
      });
    } catch (e) {
      console.error(e);
      message.error(e.message);
    }
  });

  const handleBack = useMemoizedFn(() => {
    if (history.length > 1) {
      history.goBack();
    } else {
      window.close();
    }
  });

  useMount(async () => {
    const isBooted = await wallet.isBooted();
    if (isBooted) {
      message.error('already set password, please click rabby popup');
      setTimeout(() => {
        window.close();
      }, 1000);
    }
  });

  return (
    <PasswordCard
      onBack={handleBack}
      onSubmit={handleSubmit}
      showDataCollectionToggle
    />
  );
};
