/* eslint "react-hooks/exhaustive-deps": ["error"] */
/* eslint-enable react-hooks/exhaustive-deps */
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import PQueue from 'p-queue';
import { isValidAddress } from '@ethereumjs/util';
import { AddrDescResponse } from '@rabby-wallet/rabby-api/dist/types';

import { useRabbyDispatch, useRabbySelector } from '../store';
import { IExchange } from '../component/CexSelect';

import { isSameAddress, useWallet } from '../utils';
import { KEYRING_CLASS } from 'consts';
import { useDebouncedValue } from './useDebounceValue';
import { useExchangeStore } from '../state/exchange';

const queue = new PQueue({ intervalCap: 5, concurrency: 5, interval: 1000 });
const ADDRESS_CHECK_TIMEOUT = 3000;

export const enum RiskType {
  NEVER_SEND = 1,
  SCAM_ADDRESS = 2,
  CONTRACT_ADDRESS = 3,
  CEX_NO_DEPOSIT = 4,

  FORBIDDEN_TIP = 5,
}

const riskTypePriority = {
  [RiskType.CEX_NO_DEPOSIT]: 10e-1,
  [RiskType.NEVER_SEND]: 10,
  [RiskType.CONTRACT_ADDRESS]: 10e1,
  [RiskType.SCAM_ADDRESS]: 10e3,
  [RiskType.FORBIDDEN_TIP]: 10e4,
};

export function sortRisksDesc(a: { type: RiskType }, b: { type: RiskType }) {
  return (
    riskTypePriority[b.type as keyof typeof riskTypePriority] -
    riskTypePriority[a.type as keyof typeof riskTypePriority]
  );
}

export type RiskItem = { type: RiskType; value: string };
type ForbiddenCheckParams = {
  user_addr: string;
  id?: string;
  chain_id?: string;
  to_addr: string;
};

function useTokenDepositWarning(input?: ForbiddenCheckParams) {
  const wallet = useWallet();
  const { chain_id, id, user_addr, to_addr } = input || {};
  const params = useMemo(
    () =>
      chain_id && id && user_addr && to_addr
        ? { chain_id, id, user_addr, to_addr }
        : null,
    [chain_id, id, user_addr, to_addr]
  );
  const debounced = useDebouncedValue(params, 300);
  const [result, setResult] = useState<{
    params: NonNullable<typeof params>;
    message: string;
  }>();

  useEffect(() => {
    if (!debounced) return;
    let cancelled = false;
    wallet.openapi
      .checkTokenDepositForbidden(debounced)
      .then((res) => {
        if (!cancelled) {
          setResult({ params: debounced, message: res?.msg || '' });
        }
      })
      .catch((error) => {
        console.error('checkTokenDepositForbidden error', error);
      });
    return () => {
      cancelled = true;
    };
  }, [wallet, debounced]);

  // A previous deposit warning would mask the current scam alert during debounce.
  return result?.params === params ? result.message : '';
}

function useSpoofingCheck(from: string | undefined, to: string) {
  const wallet = useWallet();
  const pair = useMemo(() => {
    if (
      !from ||
      !isValidAddress(from) ||
      !isValidAddress(to) ||
      isSameAddress(from, to)
    ) {
      return null;
    }
    return { from, to };
  }, [from, to]);
  const [result, setResult] = useState<{
    pair: NonNullable<typeof pair>;
    isSpoofing?: boolean;
  }>();

  useEffect(() => {
    if (!pair) return;
    let finished = false;
    const finish = (isSpoofing?: boolean) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      setResult({ pair, isSpoofing });
    };
    const timer = setTimeout(() => finish(), ADDRESS_CHECK_TIMEOUT);
    wallet.openapi.checkSpoofing(pair).then(
      (res) => finish(res?.is_spoofing),
      () => finish()
    );
    return () => {
      finished = true;
      clearTimeout(timer);
    };
  }, [wallet, pair]);

  // A new sender or recipient must be pending even before the effect runs.
  if (!pair) return 'skipped';
  if (result?.pair !== pair) return 'pending';
  if (typeof result.isSpoofing !== 'boolean') return 'failed';
  return result.isSpoofing ? 'spoofing' : 'clear';
}

export const useAddressRisks = (options: {
  toAddress: string;
  fromAddress?: string;
  forbiddenCheck?: ForbiddenCheckParams;
  onLoadFinished?: (/* ctx: { risks: Array<RiskItem> } */) => void;
  editCex?: IExchange | null;
  scene?: 'send-poly' | 'send-nft' | 'send-token';
}) => {
  const {
    toAddress,
    fromAddress,
    forbiddenCheck,
    editCex,
    onLoadFinished,
    scene = 'send-poly',
  } = options || {};

  const { t } = useTranslation();
  const wallet = useWallet();
  const dispatch = useRabbyDispatch();

  const accountsList = useRabbySelector(
    (state) => state.accountToDisplay.accountsList
  );
  const exchanges = useExchangeStore((state) => state.exchanges);

  const [addressDesc, setAddressDesc] = useState<
    AddrDescResponse['desc'] | undefined
  >();
  const forbiddenTip = useTokenDepositWarning(forbiddenCheck);
  const [loadingAddrDesc, setLoadingAddrDesc] = useState(true);
  const [hasNoSent, setHasNoSent] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [loadingHasTransfer, setLoadingHasTransfer] = useState(true);
  const spoofing = useSpoofingCheck(
    scene === 'send-token' ? fromAddress : undefined,
    toAddress
  );

  const risks = useMemo(() => {
    const isContract = Object.keys(addressDesc?.contract || {}).length > 0;
    const isSafeAddress = Object.keys(addressDesc?.contract || {}).some(
      (key) => {
        const contract = addressDesc?.contract?.[key];
        return !!contract?.multisig;
      }
    );
    return [
      forbiddenTip
        ? {
            type: RiskType.FORBIDDEN_TIP,
            value: forbiddenTip,
          }
        : null,
      addressDesc?.cex?.id && !addressDesc.cex.is_deposit
        ? {
            type: RiskType.CEX_NO_DEPOSIT,
            value:
              scene === 'send-poly'
                ? t('page.sendPoly.riskAlert.riskType.risks.dexNoDeposite')
                : t(
                    'page.selectToAddress.riskAlert.riskType.risks.dexNoDeposite'
                  ),
          }
        : null,
      addressDesc?.is_danger || addressDesc?.is_scam || spoofing === 'spoofing'
        ? {
            type: RiskType.SCAM_ADDRESS,
            value:
              scene === 'send-poly'
                ? t('page.sendPoly.riskAlert.riskType.risks.scamAddress')
                : t(
                    'page.selectToAddress.riskAlert.riskType.risks.scamAddress'
                  ),
          }
        : null,
      isContract && !isSafeAddress
        ? {
            type: RiskType.CONTRACT_ADDRESS,
            value:
              scene === 'send-poly'
                ? t('page.sendPoly.riskAlert.riskType.risks.contractAddress')
                : t(
                    'page.selectToAddress.riskAlert.riskType.risks.contractAddress'
                  ),
          }
        : null,
      hasNoSent
        ? {
            type: RiskType.NEVER_SEND,
            value:
              scene === 'send-poly'
                ? t('page.sendPoly.riskAlert.riskType.risks.noSend')
                : t('page.selectToAddress.riskAlert.riskType.risks.noSend'),
          }
        : null,
    ].filter((i) => !!i) as { type: RiskType; value: string }[];
  }, [forbiddenTip, scene, addressDesc, spoofing, hasNoSent, t]);

  const myTop10AccountList = useMemo(
    () =>
      accountsList
        .filter(
          (e) =>
            !(<string[]>[
              KEYRING_CLASS.WATCH,
              KEYRING_CLASS.GNOSIS,
              KEYRING_CLASS.WALLETCONNECT,
              KEYRING_CLASS.CoboArgus,
            ]).includes(e.type)
        )
        .sort((a, b) => b.balance - a.balance)
        .slice(0, 10),
    [accountsList]
  );

  const caredAddressesKey =
    fromAddress ||
    myTop10AccountList
      .map((acc) => acc.address)
      .sort()
      .join(',');

  useEffect(() => {
    if (!isValidAddress(toAddress)) {
      return;
    }
    dispatch.accountToDisplay.getAllAccountsToDisplay();
  }, [toAddress, dispatch.accountToDisplay]);

  useLayoutEffect(() => {
    if (toAddress) {
      setAddressDesc(undefined);
      setLoadingAddrDesc(true);
      setHasNoSent(false);
      setHasError(false);
      setLoadingHasTransfer(true);
    }
  }, [toAddress]);

  useEffect(() => {
    // Drop responses for an address the user has already moved away from, so
    // they cannot overwrite the description shown for the current one.
    let cancelled = false;
    (async () => {
      if (!isValidAddress(toAddress)) {
        return;
      }
      setLoadingAddrDesc(true);
      try {
        const addrDescRes = await wallet.openapi.addrDesc(toAddress);
        const cexId = await wallet.getCexId(toAddress);
        if (cancelled) return;
        if (addrDescRes) {
          if (cexId) {
            const localCexInfo = exchanges.find(
              (e) => e.id.toLowerCase() === cexId?.toLowerCase()
            );
            if (localCexInfo) {
              addrDescRes.desc.cex = {
                id: localCexInfo?.id || '',
                name: localCexInfo?.name || '',
                logo_url: localCexInfo?.logo || '',
                is_deposit: true,
              };
            }
          }
          if (editCex) {
            addrDescRes.desc.cex = {
              id: editCex?.id || '',
              name: editCex?.name || '',
              logo_url: editCex?.logo || '',
              is_deposit: true,
            };
          }
          setAddressDesc(addrDescRes.desc);
        }
      } catch (error) {
        /* empty */
      } finally {
        if (!cancelled) {
          setLoadingAddrDesc(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [toAddress, dispatch, editCex, exchanges, wallet]);

  useEffect(() => {
    if (!caredAddressesKey || !isValidAddress(toAddress)) return;

    setLoadingHasTransfer(true);
    setHasError(false);
    let finished = false;
    const finish = (hasSent: boolean, failed = false) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      setHasNoSent(!hasSent);
      setHasError(failed);
      onLoadFinished?.();
      setLoadingHasTransfer(false);
    };
    const timer = setTimeout(() => finish(false, true), ADDRESS_CHECK_TIMEOUT);

    // The queue is shared. Only settle this lookup's tasks, never clear the
    // pending checks for a new recipient or another mounted form.
    const checks = caredAddressesKey
      .split(',')
      .filter((addr) => !isSameAddress(addr, toAddress))
      .map((addr) =>
        queue.add(async () => {
          if (finished) return;
          const res = await wallet.openapi.hasTransferAllChain(addr, toAddress);
          if (res?.has_transfer) finish(true);
        })
      );
    Promise.all(checks).then(
      () => finish(false),
      () => finish(false, true)
    );
    return () => {
      finished = true;
      clearTimeout(timer);
    };
  }, [toAddress, caredAddressesKey, onLoadFinished, wallet]);

  const loading =
    loadingHasTransfer || loadingAddrDesc || spoofing === 'pending';
  return {
    risks,
    addressDesc,
    hasNoSent,
    loading,
    spoofingCheckFailed: spoofing === 'failed',
    loadingAddrDesc,
    loadingHasTransfer,
    hasNotRisk: !risks.length && !loading && !hasError && spoofing !== 'failed',
  };
};
