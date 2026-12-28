import { KEYRING_CLASS, KEYRING_TYPE } from '@/constant';
import { useImportMnemonicsStore } from '@/ui/state/importMnemonics';
import { useWallet } from '@/ui/utils';
import { obj2query } from '@/ui/utils/url';
import { useMemoizedFn, useMount } from 'ahooks';
import { message } from 'antd';
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useNewUserGuideStore } from './hooks/useNewUserGuideStore';
import { PasswordCard } from './PasswordCard';

export const NewUserSetPassword = () => {
  const { t } = useTranslation();
  const { store, setStore } = useNewUserGuideStore();
  const { type } = useParams() as { type: string };

  const [searchParams] = useSearchParams();
  const isCreated = searchParams.get('isCreated') ?? false;
  const brand = searchParams.get('brand');

  const navigate = useNavigate();
  const wallet = useWallet();

  const handlePrivateKey = useMemoizedFn(async (password: string) => {
    try {
      if (!store.privateKey) {
        throw new Error('empty private key');
      }
      await wallet.boot(password);
      await wallet.importPrivateKey(store.privateKey);
      navigate('/new-user/success');
    } catch (e) {
      console.error(e);
      message.error(e.message);
      throw e;
    }
  });

  const handleSeedPhrase = useMemoizedFn(async (password: string) => {
    try {
      if (!store.seedPhrase) {
        throw new Error('empty seed phrase');
      }
      let stashKeyringId: number | null = null;

      if (!isCreated) {
        await wallet.boot(password);
        const { keyringId, isExistedKR } =
          await wallet.generateKeyringWithMnemonic(
            store.seedPhrase,
            store.passphrase || ''
          );

        useImportMnemonicsStore.getState().switchKeyring({
          finalMnemonics: store.seedPhrase,
          passphrase: store.passphrase,
          isExistedKeyring: isExistedKR,
          stashKeyringId: keyringId,
        });
        stashKeyringId = keyringId;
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

        setStore({
          password,
        });

        navigate({
          pathname: '/new-user/success',
          search: `?hd=${KEYRING_CLASS.MNEMONIC}&keyringId=${String(
            stashKeyringId || ''
          )}&isCreated=${false}`,
        });
      } else {
        await wallet.boot(password);
        await wallet.createKeyringWithMnemonics(store.seedPhrase);
        const keyring = await wallet.getKeyringByMnemonic(
          store.seedPhrase,
          store.passphrase
        );

        stashKeyringId = await wallet.getMnemonicKeyRingIdFromPublicKey(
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

        navigate({
          pathname: '/new-user/success',
          search: `?hd=${KEYRING_CLASS.MNEMONIC}&keyringId=${stashKeyringId}&isCreated=${isCreated}`,
        });
      }
    } catch (e) {
      console.error(e);
      message.error(e.message);
    }
  });

  const handleGnosis = useMemoizedFn(async (password: string) => {
    try {
      if (!store.gnosis?.address) {
        throw new Error('empty safe address');
      }
      await wallet.boot(password);
      await wallet.importGnosisAddress(
        store.gnosis.address,
        store.gnosis.chainList.map((item) => item.network)
      );
      navigate({
        pathname: '/new-user/success',
        search: obj2query({ brand: KEYRING_TYPE.GnosisKeyring }),
      });
    } catch (e) {
      console.error(e);
      message.error(e.message);
      throw e;
    }
  });

  const handleSubmit = useMemoizedFn(async (password: string) => {
    if (type === 'private-key') {
      handlePrivateKey(password);
    }
    if (type === 'seed-phrase') {
      handleSeedPhrase(password);
    }

    if (type === 'gnosis-address') {
      handleGnosis(password);
    }

    if (
      (
        [
          KEYRING_CLASS.HARDWARE.TREZOR,
          KEYRING_CLASS.HARDWARE.ONEKEY,
          KEYRING_CLASS.HARDWARE.GRIDPLUS,
          KEYRING_CLASS.HARDWARE.LEDGER,
          KEYRING_CLASS.HARDWARE.KEYSTONE,
          KEYRING_CLASS.HARDWARE.BITBOX02,
          KEYRING_CLASS.HARDWARE.IMKEY,
        ] as string[]
      ).includes(type)
    ) {
      setStore({
        password,
      });
      navigate({
        pathname: `/new-user/import/hardware/${type}`,
        search: brand ? obj2query({ brand }) : '',
      });
    }
    return;
  });

  const handleBack = useMemoizedFn(() => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      window.close();
    }
  });

  const step = useMemo(() => {
    return (
      [
        KEYRING_CLASS.HARDWARE.TREZOR,
        KEYRING_CLASS.HARDWARE.ONEKEY,
        KEYRING_CLASS.HARDWARE.GRIDPLUS,
        KEYRING_CLASS.HARDWARE.LEDGER,
        KEYRING_CLASS.HARDWARE.KEYSTONE,
        KEYRING_CLASS.HARDWARE.IMKEY,
      ] as string[]
    ).includes(type)
      ? 1
      : 2;
  }, [type]);

  useMount(async () => {
    const isBooted = await wallet.isBooted();
    if (isBooted) {
      message.error('already set password, please click rabby popup');
      setTimeout(() => {
        window.close();
      }, 1000);
    }
  });

  useMount(async () => {
    if (type === 'private-key' && !store.privateKey) {
      navigate('/new-user/guide', { replace: true });
      return;
    }
    if (type === 'seed-phrase' && !store.seedPhrase) {
      navigate('/new-user/guide', { replace: true });
      return;
    }

    if (type === 'gnosis-address' && !store.gnosis?.address) {
      navigate('/new-user/guide', { replace: true });
      return;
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
