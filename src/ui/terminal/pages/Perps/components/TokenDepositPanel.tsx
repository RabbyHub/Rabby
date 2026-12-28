import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useWallet } from '@/ui/utils';
import type { Account } from '../types';
import { submitPerpsFunding } from '../funding';
import {
  loadFunding,
  amountIssue,
  FundingError,
  Funding,
  FundingReview,
  reviewFunding,
  recheckFunding,
} from '../tokenDeposit';

type Props = {
  account: Account;
  chainId: string;
  tokenId: string;
  hiddenBalance?: boolean;
  onRefresh?: () => Promise<void>;
};
const button =
  'h-40 w-full cursor-pointer rounded-term-element border-0 bg-term-brand-default text-term-body-14 font-bold text-term-title-1 hover:opacity-90 disabled:cursor-default disabled:bg-term-brand-disable disabled:text-term-title-1/40';
const secondary =
  'cursor-pointer border-0 bg-transparent p-0 text-term-brand-default disabled:opacity-50';

export default function TokenDepositPanel({
  account,
  chainId,
  tokenId,
  hiddenBalance,
  onRefresh,
}: Props) {
  const wallet = useWallet();
  const { t } = useTranslation();
  const label = (key: string) => t('page.terminal.tokenDeposit.' + key);
  const [attempt, reload] = useState(0);
  const [funding, setFunding] = useState<Funding>();
  const [amount, setAmount] = useState('');
  const [review, setReview] = useState<FundingReview>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ status: string; hashes: string[] }>();
  const executing = useRef(false);
  const live = useRef(false);
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    setReview(undefined);
    let cancelled = false;
    setError('');
    setFunding(undefined);
    loadFunding(wallet, account, chainId, tokenId)
      .then((f) => {
        if (!cancelled) setFunding(f);
      })
      .catch((e) => {
        if (!cancelled)
          setError(e instanceof FundingError ? e.message : 'unavailable');
      });
    return () => {
      cancelled = true;
    };
  }, [
    wallet,
    account.address,
    account.type,
    account.brandName,
    chainId,
    tokenId,
    attempt,
  ]);

  useEffect(() => {
    if (!review || busy) return;
    const timeout = setTimeout(() => {
      setReview(undefined);
      setError('expired');
    }, Math.max(0, review.expires - Date.now()));
    return () => clearTimeout(timeout);
  }, [review, busy]);

  const hash =
    result?.status === 'submitted'
      ? result.hashes[result.hashes.length - 1]
      : undefined;
  const chainNumber = funding?.chain.id;
  useEffect(() => {
    if (!hash || !chainNumber) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const history = await wallet
        .getTransactionHistory(account.address)
        .catch(() => undefined);
      if (cancelled) return;
      const group = history?.completeds.find(
        (g) =>
          g.chainId === chainNumber &&
          g.txs.some((tx) => tx.hash?.toLowerCase() === hash.toLowerCase())
      );
      const original = group?.txs.find(
        (tx) => tx.hash?.toLowerCase() === hash.toLowerCase()
      );
      if (
        original &&
        (original.isCompleted ||
          group?.txs.some((tx) => tx.isCompleted) ||
          group?.isSubmitFailed)
      ) {
        // Another transaction may have won the nonce. Its success proves nothing about this deposit.
        const status = !original.isCompleted
          ? 'interrupted'
          : original.failed || original.isSubmitFailed
          ? 'failed'
          : 'confirmed';
        setResult((prev) => prev && { ...prev, status });
        void refresh.current?.().catch(() => undefined);
      } else timer = setTimeout(poll, 5000);
    };
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [hash, account.address, chainNumber, wallet]);

  const proceed = async () => {
    if (!funding || executing.current) return;
    executing.current = true;
    setBusy(true);
    setError('');
    let dispatched = false;
    try {
      if (!review) {
        const next = await reviewFunding(wallet, account, funding, amount);
        if (live.current) setReview(next);
        return;
      }
      await recheckFunding(wallet, account, review);
      if (!live.current) return;
      dispatched = true;
      const { revision, expires } = review;
      const hashes = await submitPerpsFunding(
        wallet,
        account,
        review.prepared,
        { revision, expires }
      );
      if (live.current) setResult({ status: 'submitted', hashes });
    } catch (e) {
      if (!live.current) return;
      setReview(undefined);
      if (dispatched) {
        const message =
          e && typeof e === 'object' && 'message' in e
            ? String(e.message)
            : String(e);
        const submitted = message.match(
          /Perps deposit incomplete\. Check transaction history before retrying\. Submitted: (.+)$/
        )?.[1];
        const hashes = [
          ...new Set(
            (submitted ?? '')
              .split(', ')
              .filter((h) => /^0x[a-fA-F0-9]{64}$/.test(h))
          ),
        ];
        if (
          !submitted &&
          /^(Error: )?(Deposit quote expired|Perps account changed|Transaction rejected before signing)$/.test(
            message
          )
        ) {
          setError(
            message.endsWith('Perps account changed')
              ? 'mismatch'
              : message.endsWith('Deposit quote expired')
              ? 'expired'
              : 'rejected'
          );
          return;
        }
        if (hashes.length) void refresh.current?.().catch(() => undefined);
        setResult({ status: 'interrupted', hashes });
      } else setError(e instanceof FundingError ? e.message : 'unavailable');
    } finally {
      executing.current = false;
      if (live.current) setBusy(false);
    }
  };

  const link = (
    <Link className="text-term-brand-default" to="/perps">
      {label('check')}
    </Link>
  );
  if (result)
    return (
      <div
        role="status"
        className="flex w-full min-w-0 flex-col gap-12 self-start break-all"
      >
        <strong className="text-term-title-1">{label(result.status)}</strong>
        {result.hashes.map((hash) => (
          <span className="select-all font-mono text-term-caption-1" key={hash}>
            {hash}
          </span>
        ))}
        {link}
      </div>
    );
  if (!funding)
    return (
      <div
        role="status"
        className="flex flex-col items-center gap-12 text-center"
      >
        {label(error || 'loading')}
        {error === 'mismatch' && link}
        {error && (
          <button
            type="button"
            className={secondary}
            onClick={() => reload((n) => n + 1)}
          >
            {label('refresh')}
          </button>
        )}
      </div>
    );
  const { token, chain, max, available, direct } = funding;
  const issue = amountIssue(funding, amount);
  const prepared = review?.prepared;
  const quote = prepared?.quote;
  const row = (key: string, value: React.ReactNode) => (
    <div className="flex items-start justify-between gap-12">
      <span>{label(key)}</span>
      <span className="min-w-0 break-all text-right text-term-title-1">
        {value}
      </span>
    </div>
  );
  return (
    <div className="flex w-full min-w-0 flex-col gap-12 self-start text-term-body-14">
      <div className="rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input p-12">
        <div className="mb-8 flex items-center justify-between gap-8 text-term-caption-1">
          <span className="truncate">{chain.name}</span>
          <span className="truncate">
            {label('balance')} {hiddenBalance ? '****' : available.toFixed()}
          </span>
          {!review && (
            <button
              type="button"
              className={secondary}
              disabled={busy || max.lte(0)}
              onClick={() => {
                setAmount(max.toFixed());
                setError('');
              }}
            >
              {label('max')}
            </button>
          )}
        </div>
        <div className="flex items-center gap-8">
          <input
            aria-label={label('amount')}
            className="w-0 min-w-0 flex-1 border-0 bg-transparent p-0 text-term-title-20 font-bold text-term-title-1"
            inputMode="decimal"
            autoComplete="off"
            maxLength={80}
            placeholder="0.00"
            value={amount}
            readOnly={busy || !!review}
            onChange={(e) => {
              if (/^\d*\.?\d*$/.test(e.target.value)) {
                setAmount(e.target.value);
                setError('');
              }
            }}
          />
          <strong className="max-w-[45%] truncate text-term-title-1">
            {token.symbol}
          </strong>
        </div>
      </div>
      {row(
        'destination',
        <span title={account.address}>
          Perps · {account.address.slice(0, 6)}…{account.address.slice(-4)}
        </span>
      )}
      {row(
        'route',
        direct ? label('direct') : prepared?.bridgeId || label('bridge')
      )}
      {review && prepared ? (
        <>
          {row('receive', prepared.usdc + ' USDC')}
          {row(
            'gasReserve',
            review.gas.toFixed() + ' ' + chain.nativeTokenSymbol
          )}
          {quote &&
            row(
              'fees',
              '$' +
                (
                  (quote.protocol_fee?.usd_value ?? 0) +
                  (quote.rabby_fee?.usd_value ?? 0)
                ).toFixed(2)
            )}
          {!!prepared.duration && row('eta', '~' + prepared.duration + ' s')}
          {prepared.txs.length > 1 && (
            <span className="text-term-caption-1">{label('approval')}</span>
          )}
        </>
      ) : (
        <span className="text-term-caption-1">
          {label(direct ? 'minimumUSDC' : 'minimum')}
        </span>
      )}
      {(error || (amount && issue)) && (
        <div role="alert" className="text-term-red-default">
          {label(error || issue!)}{' '}
          {error && (
            <button
              type="button"
              className={secondary}
              onClick={() => reload((n) => n + 1)}
            >
              {label('refresh')}
            </button>
          )}
        </div>
      )}
      <button
        type="button"
        className={button}
        disabled={busy || !!issue || !!error}
        onClick={proceed}
      >
        {label(busy ? 'loading' : review ? 'confirm' : 'review')}
      </button>
      {review && (
        <button
          type="button"
          disabled={busy}
          className={secondary}
          onClick={() => setReview(undefined)}
        >
          {label('back')}
        </button>
      )}
    </div>
  );
}
