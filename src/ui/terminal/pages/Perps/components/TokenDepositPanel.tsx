import React, { useEffect, useRef, useState } from 'react';
import BigNumber from 'bignumber.js';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useWallet } from '@/ui/utils';
import { ellipsis } from '@/ui/utils/address';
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
  previewFundingReceive,
  formatDepositRoute,
} from '../tokenDeposit';

type Props = {
  account: Account;
  chainId: string;
  tokenId: string;
  hiddenBalance?: boolean;
  onRefresh?: () => Promise<void>;
};

const POLL_INTERVAL_MS = 5000;
const MAX_POLL_ATTEMPTS = 120; // 10 minutes max

const primaryButton =
  'h-40 min-w-0 flex-1 cursor-pointer rounded-term-element border-0 bg-term-brand-default px-12 text-term-caption-2 font-bold text-term-title-1 hover:opacity-90 disabled:cursor-default disabled:bg-term-brand-disable disabled:text-term-title-1/40 @[340px]/detail:text-term-body-14';
const secondaryButton =
  'h-40 shrink-0 cursor-pointer rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-10 text-term-caption-2 font-bold text-term-title-1 hover:bg-term-card-bg-medium disabled:cursor-default disabled:opacity-40 @[340px]/detail:px-14 @[340px]/detail:text-term-body-14';
const chipButton =
  'h-[24px] shrink-0 cursor-pointer rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-8 text-term-caption-1 font-medium text-term-title-1 hover:bg-term-card-bg-medium disabled:cursor-default disabled:opacity-40';
const linkButton =
  'cursor-pointer border-0 bg-transparent p-0 text-term-brand-default disabled:opacity-50';

function formatUsdc(value: string | number) {
  const n = new BigNumber(value);
  if (!n.isFinite()) return String(value);
  return n.decimalPlaces(6, BigNumber.ROUND_DOWN).toFormat();
}

function classifyPreSignError(message: string): string | null {
  const clean = message.replace(/^Error:\s*/, '');
  if (clean === 'Batch gas exceeds reviewed budget') return 'highGas';
  if (clean === 'Perps account changed') return 'mismatch';
  if (
    clean === 'Deposit quote expired' ||
    clean === 'Batch nonce changed' ||
    clean === 'Conflicting batch nonce'
  )
    return 'expired';
  if (clean === 'Transaction rejected before signing') return 'rejected';
  if (
    clean.startsWith('Pre-execution failed at step ') ||
    clean === 'Batch pre-execution timed out' ||
    clean === 'Batch pre-execution stopped' ||
    clean === 'Batch policy denied' ||
    clean === 'Invalid pending nonce' ||
    clean === 'Invalid batch gas estimate' ||
    clean === 'Invalid transaction batch' ||
    clean === 'Invalid transaction batch length' ||
    clean === 'Invalid deposit gas budget'
  )
    return 'preExecFailed';
  return null;
}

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
  const { address, type, brandName, alianName } = account;

  const [attempt, reload] = useState(0);
  const [funding, setFunding] = useState<Funding>();
  const [amount, setAmount] = useState('');
  const [preview, setPreview] = useState<{
    usdc: string;
    bridgeId?: string;
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [review, setReview] = useState<FundingReview>();
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ status: string; hashes: string[] }>();

  const executing = useRef(false);
  const live = useRef(false);
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;
  const accountRef = useRef(account);
  accountRef.current = account;

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  useEffect(() => {
    setReview(undefined);
    setArmed(false);
    setPreview(null);
    setPreviewLoading(false);
    let cancelled = false;
    setError('');
    setFunding(undefined);
    loadFunding(
      wallet,
      { address, type, brandName, ...(alianName ? { alianName } : {}) },
      chainId,
      tokenId
    )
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
  }, [wallet, address, type, brandName, alianName, chainId, tokenId, attempt]);

  // Live estimated receive preview on Step 1 when a valid amount is entered.
  useEffect(() => {
    if (!funding || review || !amount || amountIssue(funding, amount)) {
      setPreview(null);
      setPreviewLoading(false);
      return;
    }
    if (funding.direct) {
      setPreview({ usdc: new BigNumber(amount).toFixed() });
      setPreviewLoading(false);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    const timer = setTimeout(() => {
      previewFundingReceive(wallet, accountRef.current, funding, amount)
        .then((next) => {
          if (!cancelled) {
            setPreview(next);
            setPreviewLoading(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setPreview(null);
            setPreviewLoading(false);
          }
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [wallet, funding, amount, review]);

  useEffect(() => {
    if (!review || busy) return;
    const timeout = setTimeout(() => {
      setReview(undefined);
      setArmed(false);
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
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const history = await wallet
        .getTransactionHistory(address)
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
      } else if (++attempts >= MAX_POLL_ATTEMPTS) {
        setResult((prev) => prev && { ...prev, status: 'timeout' });
      } else {
        timer = setTimeout(poll, POLL_INTERVAL_MS);
      }
    };
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [hash, address, chainNumber, wallet]);

  const proceed = async () => {
    if (!funding || executing.current) return;
    executing.current = true;
    setBusy(true);
    setError('');
    let dispatched = false;
    try {
      if (!review) {
        const next = await reviewFunding(
          wallet,
          accountRef.current,
          funding,
          amount
        );
        if (live.current) {
          setReview(next);
          setArmed(false);
        }
        return;
      }
      await recheckFunding(wallet, accountRef.current, review);
      if (!live.current) return;
      dispatched = true;
      const { revision, expires, maxGasWei } = review;
      const hashes = await submitPerpsFunding(
        wallet,
        accountRef.current,
        review.prepared,
        { revision, expires, ...(maxGasWei ? { maxGasWei } : {}) }
      );
      if (live.current) setResult({ status: 'submitted', hashes });
    } catch (e) {
      if (!live.current) return;
      setReview(undefined);
      setArmed(false);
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
        const preSignCode = !submitted ? classifyPreSignError(message) : null;
        if (preSignCode) {
          setError(preSignCode);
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
        {result.hashes.map((txHash) => (
          <span
            className="select-all font-mono text-term-caption-1"
            key={txHash}
          >
            {txHash}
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
            className={linkButton}
            onClick={() => reload((n) => n + 1)}
          >
            {label('refresh')}
          </button>
        )}
      </div>
    );

  const {
    token,
    chain,
    max,
    available,
    direct,
    accountName,
    perpsBalance,
  } = funding;
  const issue = amountIssue(funding, amount);
  const prepared = review?.prepared;
  const quote = prepared?.quote;
  const shortAddr = ellipsis(address);
  const displayName = accountName || shortAddr;
  const payingWalletLabel =
    displayName === shortAddr ? shortAddr : `${displayName} · ${shortAddr}`;

  const row = (key: string, value: React.ReactNode, title?: string) => (
    <div className="flex items-start justify-between gap-12">
      <span className="shrink-0 text-term-text-foot">{label(key)}</span>
      <span
        title={title}
        className="min-w-0 break-words text-right font-bold text-term-title-1 tabular-nums"
      >
        {value}
      </span>
    </div>
  );

  if (review && prepared) {
    const bridgeFeesUsd = quote
      ? (quote.protocol_fee?.usd_value ?? 0) + (quote.rabby_fee?.usd_value ?? 0)
      : 0;
    return (
      <div className="flex w-full min-w-0 flex-col gap-12 self-start text-term-body-14">
        <h3 className="m-0 text-term-body-16 font-bold text-term-title-1">
          {label('reviewTitle')}
        </h3>
        <div className="flex flex-col gap-10">
          {row('payingWallet', payingWalletLabel, address)}
          {row('sourceNetwork', chain.name)}
          {row('amountToPay', `${review.amount} ${token.symbol}`)}
          {row('route', formatDepositRoute(funding, prepared.bridgeId))}
          {row('receive', `${formatUsdc(prepared.usdc)} USDC`)}
          {row(
            'gasReserve',
            `${review.gas.toFixed()} ${chain.nativeTokenSymbol}`
          )}
          {quote && row('fees', `$${bridgeFeesUsd.toFixed(2)}`)}
          {!!prepared.duration && row('eta', `~${prepared.duration} s`)}
        </div>
        {prepared.txs.length > 1 && (
          <span className="text-term-caption-1 text-term-text-foot">
            {label('approval')}
          </span>
        )}
        <div className="flex items-center gap-8 pt-4">
          <button
            type="button"
            disabled={busy}
            className={secondaryButton}
            onClick={() => {
              setReview(undefined);
              setArmed(false);
            }}
          >
            {label('back')}
          </button>
          {armed ? (
            <>
              <button
                type="button"
                disabled={busy}
                className={primaryButton}
                onClick={proceed}
              >
                {label(busy ? 'loading' : 'confirm')}
              </button>
              <button
                type="button"
                disabled={busy}
                aria-label={label('cancelConfirm')}
                className="grid h-40 w-40 shrink-0 cursor-pointer place-items-center rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small text-term-body-16 font-bold text-term-text-body hover:bg-term-card-bg-medium hover:text-term-title-1 disabled:cursor-default disabled:opacity-40"
                onClick={() => setArmed(false)}
              >
                ×
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busy}
              className={primaryButton}
              onClick={() => setArmed(true)}
            >
              {label('depositCta')}
            </button>
          )}
        </div>
      </div>
    );
  }

  const setHalf = () => {
    const decimals = Math.min(token.decimals ?? 6, 8);
    const half = new BigNumber(max.toFixed())
      .div(2)
      .decimalPlaces(decimals, BigNumber.ROUND_DOWN);
    setAmount(half.toFixed());
    setError('');
  };

  const routeLabel = formatDepositRoute(funding, preview?.bridgeId);
  const perpsBalanceDisplay = hiddenBalance
    ? '****'
    : perpsBalance !== null && perpsBalance !== undefined
    ? `${formatUsdc(perpsBalance)} USDC`
    : '—';

  return (
    <div className="flex w-full min-w-0 flex-col gap-12 self-start text-term-body-14">
      <div className="rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input p-14">
        <div className="flex items-center justify-between gap-8">
          <span className="truncate text-term-caption-1 text-term-text-foot">
            {label('amount')}
          </span>
          <div className="flex shrink-0 items-center gap-6">
            <button
              type="button"
              className={chipButton}
              disabled={busy || max.lte(0)}
              onClick={setHalf}
            >
              50%
            </button>
            <button
              type="button"
              className={chipButton}
              disabled={busy || max.lte(0)}
              onClick={() => {
                setAmount(max.toFixed());
                setError('');
              }}
            >
              {label('max')}
            </button>
          </div>
        </div>
        <div className="mt-8 flex items-center gap-8">
          <input
            aria-label={label('amount')}
            className="w-0 min-w-0 flex-1 border-0 bg-transparent p-0 text-term-title-24 font-bold tabular-nums text-term-title-1 outline-none placeholder:text-term-text-info"
            inputMode="decimal"
            autoComplete="off"
            maxLength={80}
            placeholder="0"
            value={amount}
            readOnly={busy}
            onChange={(e) => {
              if (/^\d*\.?\d*$/.test(e.target.value)) {
                setAmount(e.target.value);
                setError('');
              }
            }}
          />
        </div>
        <div className="mt-8 truncate text-term-caption-1 tabular-nums text-term-text-foot">
          {label('availableBalance')}:{' '}
          {hiddenBalance
            ? '****'
            : `${new BigNumber(available).toFixed()} ${token.symbol}`}
        </div>
      </div>

      <div className="flex flex-col gap-10">
        {row('destination', `${displayName} · Perps`, address)}
        {row('accountBalance', perpsBalanceDisplay)}
        {row('depositRoute', routeLabel)}
        {Boolean(amount && !issue) &&
          row(
            'receive',
            previewLoading
              ? label('loading')
              : preview
              ? `${formatUsdc(preview.usdc)} USDC`
              : '—'
          )}
      </div>

      {!amount && !error && (
        <span className="text-term-caption-1 text-term-text-foot">
          {label(direct ? 'minimumUSDC' : 'minimum')}
        </span>
      )}

      {(error || (amount && issue)) && (
        <div role="alert" className="text-term-red-default">
          {label(error || issue!)}{' '}
          {error && (
            <button
              type="button"
              className={linkButton}
              onClick={() => reload((n) => n + 1)}
            >
              {label('refresh')}
            </button>
          )}
        </div>
      )}

      <button
        type="button"
        className="h-40 w-full cursor-pointer rounded-term-element border-0 bg-term-brand-default px-12 text-term-body-14 font-bold text-term-title-1 hover:opacity-90 disabled:cursor-default disabled:bg-term-brand-disable disabled:text-term-title-1/40"
        disabled={busy || !!issue || !!error}
        onClick={proceed}
      >
        {label(busy ? 'loading' : 'review')}
      </button>
    </div>
  );
}
