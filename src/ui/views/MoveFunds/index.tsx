import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Input, message, Select } from 'antd';
import { useQuery } from '@tanstack/react-query';
import BigNumber from 'bignumber.js';
import { CHAINS_ENUM } from '@/types/chain';
import { CAN_ESTIMATE_L1_FEE_CHAINS } from '@/constant';
import { findChain } from '@/utils/chain';
import { PageHeader } from 'ui/component';
import AuthenticationModalPromise from 'ui/component/AuthenticationModal';
import ChainSelectorInForm from '@/ui/component/ChainSelector/InForm';
import { useWallet } from 'ui/utils';
import { useSearchParams } from '@/ui/hooks/useSearchParams';
import { usePopupContainer } from '@/ui/hooks/usePopupContainer';
import { createQueryKey } from '@/ui/query/queryKey';

/**
 * Moves one asset from an address whose public key is visible to the next
 * unused address of the same seed phrase.
 *
 * This page only sends choices to the background: which network, which
 * asset, how much stays behind. It never holds a recipient or a transaction.
 * The destination and the plan live in moverService.
 */

type Wallet = ReturnType<typeof useWallet>;
type Plan = Awaited<ReturnType<Wallet['moverPlan']>>;
type Sent = Awaited<ReturnType<Wallet['moverSend']>>;
type Outcome = Awaited<ReturnType<Wallet['moverOutcome']>>;

const CARD = 'mb-12 rounded-[6px] bg-r-neutral-card-1 p-16';
const LABEL = 'mb-8 text-[13px] text-r-neutral-body';
const VALUE = 'break-all text-[14px] font-medium text-r-neutral-title-1';

// From the smallest unit to a readable amount, and back.
const fromUnits = (units: string, decimals: number) =>
  new BigNumber(units).shiftedBy(-decimals).toFixed();
const toUnits = (amount: string, decimals: number) => {
  const value = new BigNumber(amount || 0);
  if (!value.isFinite() || value.lt(0)) return undefined;
  return value.shiftedBy(decimals).toFixed(0, BigNumber.ROUND_DOWN);
};

const MoveFunds = () => {
  const { t } = useTranslation();
  const wallet = useWallet();
  const { getContainer } = usePopupContainer();
  const { address } = useSearchParams<{ address?: string }>();

  const [to, setTo] = useState<{ address: string; index: number }>();
  const [unchecked, setUnchecked] = useState<number[]>([]);
  const [chainEnum, setChainEnum] = useState<CHAINS_ENUM>(CHAINS_ENUM.ETH);
  const [tokenId, setTokenId] = useState<string>();
  const [keep, setKeep] = useState('');
  const [keepNative, setKeepNative] = useState('');
  const [plan, setPlan] = useState<Plan>();
  const [sent, setSent] = useState<Sent>();
  const [outcome, setOutcome] = useState<Outcome>();
  const [busy, setBusy] = useState(false);

  const chain = findChain({ enum: chainEnum });

  // Same key as the address page, so the answer is shared.
  const { data: status } = useQuery({
    queryKey: createQueryKey('bunkerStatus', { address }),
    queryFn: () => wallet.getBunkerStatus(address!),
    enabled: !!address,
  });
  const { data: tokens = [] } = useQuery({
    queryKey: createQueryKey('moveFundsTokens', {
      address,
      chainId: chain?.serverId,
    }),
    queryFn: () => wallet.openapi.listToken(address!, chain!.serverId),
    enabled: !!to && !!address && !!chain,
  });
  const { data: tied = [] } = useQuery({
    queryKey: createQueryKey('moveFundsTied', { address, chainId: chain?.id }),
    queryFn: () => wallet.moverTied(chain!.id),
    enabled: !!to && !!chain,
  });

  if (!address || !chain) return null;

  const token = tokens.find((item) => item.id === tokenId);
  const isNative = token?.id === chain.nativeTokenAddress;

  // Any new choice makes the reviewed transfer stale.
  const choose = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setPlan(undefined);
    setSent(undefined);
    setOutcome(undefined);
  };

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    try {
      await job();
    } catch (e) {
      message.error((e as Error)?.message || t('page.bunker.move.failed'));
    } finally {
      setBusy(false);
    }
  };

  // `accepted`: networks the user agreed to leave unchecked.
  const handleFind = (accepted: number[]) =>
    AuthenticationModalPromise({
      title: t('page.bunker.move.findTitle'),
      checklist: [
        t('page.bunker.move.findAdds'),
        t('page.bunker.move.findSealed'),
        t('page.bunker.move.findOtherWallets'),
        // A full history has dropped older messages, so Rabby's own check
        // of the new address is weaker.
        ...(status?.historyFull ? [t('page.bunker.move.findHistoryFull')] : []),
      ],
      confirmText: t('global.confirm'),
      cancelText: t('global.Cancel'),
      validationHandler: async (password) => {
        try {
          setTo(await wallet.moverFindDestination(password, address, accepted));
          setUnchecked([]);
        } catch (e) {
          const ids = /^Could not check chains (.+)$/.exec(
            (e as Error)?.message || ''
          )?.[1];
          if (!ids) throw e;
          setUnchecked(ids.split(', ').map(Number));
        }
      },
      onCancel: () => undefined,
      wallet,
      getContainer,
    });

  const handleReview = () =>
    run(async () => {
      if (!token) return;
      const stays = isNative ? '0' : toUnits(keep, token.decimals);
      const staysNative = toUnits(keepNative, chain.nativeTokenDecimals);
      if (stays === undefined || staysNative === undefined) {
        throw new Error(t('page.bunker.move.badAmount'));
      }
      setPlan(
        await wallet.moverPlan({
          chainId: chain.id,
          asset: isNative
            ? { kind: 'native' }
            : { kind: 'erc20', token: token.id },
          keep: stays,
          keepNative: staysNative,
        })
      );
    });

  const handleSend = () =>
    run(async () => {
      try {
        setSent(await wallet.moverSend());
      } catch (e) {
        // The background drops a plan once signing starts. Review again.
        setPlan(undefined);
        throw e;
      }
    });

  const handleOutcome = () =>
    run(async () => setOutcome(await wallet.moverOutcome()));

  const amountInput = (
    symbol: string,
    value: string,
    set: (value: string) => void
  ) => (
    <>
      <div className={`${LABEL} mt-12`}>
        {t('page.bunker.move.keep', { symbol })}
      </div>
      <Input
        value={value}
        placeholder="0"
        onChange={(e) => choose(set)(e.target.value)}
      />
    </>
  );

  return (
    <div className="min-h-full overflow-auto bg-r-neutral-bg-2 px-20 pb-20">
      <PageHeader wrapperClassName="bg-r-neutral-bg-2" fixed>
        {t('page.bunker.move.title')}
      </PageHeader>

      <div className={CARD}>
        <div className={LABEL}>{t('page.bunker.move.from')}</div>
        <div className={VALUE}>{address}</div>
        <div className={`${LABEL} mt-12`}>{t('page.bunker.move.to')}</div>
        {to ? (
          <div className={VALUE}>
            {to.address}
            <div className="mt-4 text-[13px] font-normal text-r-neutral-body">
              {t('page.bunker.move.toNote', { index: to.index })}
            </div>
          </div>
        ) : (
          <>
            {unchecked.length ? (
              <div className="mb-8 text-[13px] text-r-red-default">
                {t('page.bunker.move.unchecked', {
                  names: unchecked
                    .map((id) => findChain({ id })?.name || id)
                    .join(', '),
                })}
              </div>
            ) : null}
            <Button type="primary" onClick={() => handleFind(unchecked)}>
              {unchecked.length
                ? t('page.bunker.move.findAnyway')
                : t('page.bunker.move.find')}
            </Button>
          </>
        )}
      </div>

      {to ? (
        <div className={CARD}>
          <div className={LABEL}>{t('page.bunker.move.network')}</div>
          <ChainSelectorInForm
            value={chainEnum}
            onChange={choose((value: CHAINS_ENUM) => {
              setChainEnum(value);
              setTokenId(undefined);
            })}
            excludeChains={CAN_ESTIMATE_L1_FEE_CHAINS as CHAINS_ENUM[]}
            hideTestnetTab
            getContainer={getContainer}
          />
          <div className={`${LABEL} mt-12`}>{t('page.bunker.move.asset')}</div>
          <Select
            className="w-full"
            value={tokenId}
            placeholder={t('page.bunker.move.assetPlaceholder')}
            onChange={choose(setTokenId)}
            options={tokens.map((item) => ({
              value: item.id,
              label: `${item.symbol}: ${new BigNumber(item.amount).toFixed()}`,
            }))}
          />
          {token && !isNative ? amountInput(token.symbol, keep, setKeep) : null}
          {amountInput(chain.nativeTokenSymbol, keepNative, setKeepNative)}
          {tied.map((note) => (
            <div key={note} className="mt-8 text-[13px] text-r-neutral-foot">
              {note}
            </div>
          ))}
          <Button
            className="mt-12"
            type="primary"
            disabled={!token || busy || !!plan}
            onClick={handleReview}
          >
            {t('page.bunker.move.review')}
          </Button>
        </div>
      ) : null}

      {plan && token ? (
        <div className={CARD}>
          <div className={LABEL}>{t('page.bunker.move.amount')}</div>
          <div className={VALUE}>
            {fromUnits(plan.amount, token.decimals)} {token.symbol}
          </div>
          <div className={`${LABEL} mt-12`}>{t('page.bunker.move.fee')}</div>
          <div className={VALUE}>
            {fromUnits(plan.maxFeeCost, chain.nativeTokenDecimals)}{' '}
            {chain.nativeTokenSymbol}
          </div>
          <div className="mt-12 text-[13px] text-r-neutral-body">
            {t('page.bunker.move.reviewNote', {
              nonce: plan.nonce,
              tail: plan.to.slice(-4),
            })}
          </div>
          {sent ? (
            <>
              <div className="mt-12 text-[13px] text-r-neutral-body">
                {sent.error
                  ? t('page.bunker.move.sendError', { error: sent.error })
                  : t('page.bunker.move.sent')}
              </div>
              <div className={`${VALUE} mt-4`}>{sent.hash}</div>
              {outcome ? (
                <div className="mt-12 text-[13px] text-r-neutral-title-1">
                  {t(`page.bunker.move.result.${outcome.result}`)}{' '}
                  {outcome.old && outcome.new
                    ? t('page.bunker.move.where', {
                        old: fromUnits(outcome.old, token.decimals),
                        new: fromUnits(outcome.new, token.decimals),
                        symbol: token.symbol,
                      })
                    : t('page.bunker.move.whereUnknown')}
                </div>
              ) : null}
              <Button className="mt-12" disabled={busy} onClick={handleOutcome}>
                {t('page.bunker.move.checkResult')}
              </Button>
            </>
          ) : (
            <Button
              className="mt-12"
              type="primary"
              disabled={busy}
              onClick={handleSend}
            >
              {t('page.bunker.move.send')}
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
};

export default MoveFunds;
