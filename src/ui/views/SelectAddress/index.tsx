import React, { useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { KEYRING_CLASS } from 'consts';
import { HDManager } from '../HDManager/HDManager';
import { useImportMnemonicsStore } from '@/ui/state/importMnemonics';
import { useMount } from 'ahooks';

type State = {
  keyring: string;
  isMnemonics?: boolean;
  isWebHID?: boolean;
  path?: string;
  keyringId?: number | null;
  ledgerLive?: boolean;
  brand?: string;
};

const SelectAddress = () => {
  const state = (useLocation().state ?? {}) as State;
  const [searchParams] = useSearchParams();
  const keyringIdParam = searchParams.get('keyringId');

  state.keyring =
    state?.keyring || ((searchParams.get('hd') ?? undefined) as string);
  state.brand = state?.brand || (searchParams.get('brand') ?? undefined);
  if (keyringIdParam && !state.keyringId) {
    state.keyringId = Number(keyringIdParam);
  }

  const [isMounted, setIsMounted] = React.useState(false);
  const initMnemonics = async () => {
    if (isMnemonic) {
      useImportMnemonicsStore.getState().switchKeyring({
        stashKeyringId: keyringId.current as number,
      });
    }

    setIsMounted(true);
  };
  // Run once per mount: `switchKeyring` resets the import store, including the
  // queried-account cache the address toggles read from. Keying the effect on
  // the query once wiped that cache whenever an ancestor re-rendered, and the
  // next toggle threw on the missing account.
  // `keyringId` is a ref fixed at mount, so there is nothing to re-sync.
  useMount(() => {
    initMnemonics();
  });

  const { keyring, brand } = state;
  const keyringId = useRef<number | null | undefined>(state.keyringId);
  const isMnemonic = keyring === KEYRING_CLASS.MNEMONIC;

  if (isMnemonic) {
    if (!isMounted) return null;
  }

  return (
    <HDManager
      keyringId={keyringId.current ?? null}
      keyring={keyring}
      brand={brand}
    />
  );
};

export default SelectAddress;
