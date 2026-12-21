import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import type { TerminalSigningFixture } from '@/background/service/terminalSigning';
import { cn } from '@/ui/utils/cn';
import { useWallet } from '@/ui/utils/WalletContext';

type Fixture = Omit<TerminalSigningFixture, 'input'>;
const key = 'page.terminal.security.signaturesPage';
const harness = `${key}.harness`;
const button =
  'rounded-term-element bg-term-card-bg-small px-12 py-8 font-medium text-term-title-1 hover:bg-term-brand-1 disabled:opacity-50';
const boundaries = ['lock', 'unlock', 'switchAccount', 'switchChain'] as const;

export function TestHarness({
  busy,
  hasPending,
  onBusyChange,
  onRefresh,
}: {
  busy: boolean;
  hasPending: boolean;
  onBusyChange: (busy: boolean) => void;
  onRefresh: (requestId?: string | null) => void;
}) {
  const { t } = useTranslation();
  const wallet = useWallet();
  const location = useLocation();
  const navigate = useNavigate();
  const locationRef = useRef(location);
  locationRef.current = location;
  const [open, setOpen] = useState(false);
  const [fixtures, setFixtures] = useState<Fixture[]>();
  const [selected, setSelected] = useState('');
  const [feedback, setFeedback] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    let current = true;
    wallet.listTerminalSigningFixtures().then(
      (list) => {
        if (current) setFixtures(list);
      },
      () => {
        if (current) setFixtures([]);
      }
    );
    return () => {
      current = false;
    };
  }, [open, wallet]);

  const run = async (action: () => Promise<string | null | void>) => {
    if (busy) return;
    const startLocation = locationRef.current;
    onBusyChange(true);
    setFailed(false);
    setFeedback('');
    try {
      const result = await action();
      if (locationRef.current === startLocation) {
        onRefresh(result === undefined ? undefined : result);
      }
    } catch {
      setFailed(true);
      onRefresh();
    } finally {
      onBusyChange(false);
    }
  };

  const simulateHandoff = async (id: string) => {
    const startLocation = locationRef.current;
    const { handoffId } = await wallet.simulateTerminalSigningHandoff(id);
    if (locationRef.current === startLocation) {
      navigate({ search: `?handoffId=${encodeURIComponent(handoffId)}` });
    }
  };

  const simulateBoundary = async (kind: typeof boundaries[number]) => {
    const session = await wallet.simulateTerminalSigningSessionBoundary(kind);
    setFeedback(
      t(`${harness}.session`, {
        account: session.accountRef,
        chain: session.chainId,
        state: t(`${harness}.${session.locked ? 'locked' : 'unlocked'}`),
      })
    );
  };

  const fixture =
    fixtures?.find((item) => item.id === selected) ?? fixtures?.[0];
  const handoffHint = hasPending
    ? 'pending'
    : fixture?.expectedDecision === 'deny' ||
      fixture?.expectedDecision === 'unavailable'
    ? 'ineligible'
    : undefined;

  return (
    <details
      className="col-span-full min-w-0 rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large p-16 text-term-text-body"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer font-bold text-term-title-1">
        {t(`${harness}.title`)}
      </summary>
      {open && (
        <div className="mt-12 flex flex-col gap-12">
          <p>{t(`${key}.simulation`)}</p>
          {fixture ? (
            <>
              <label className="flex flex-wrap items-center gap-8">
                {t(`${harness}.fixture`)}
                <select
                  className="h-[40px] min-w-0 max-w-full rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-8 py-6 text-term-body-14 font-normal text-term-title-1 [color-scheme:dark]"
                  disabled={busy}
                  value={fixture.id}
                  onChange={(event) => setSelected(event.target.value)}
                >
                  {fixtures?.map((item) => (
                    <option
                      key={item.id}
                      value={item.id}
                      className="bg-term-card-bg-medium text-term-title-1"
                    >
                      {item.category} · {item.label}
                    </option>
                  ))}
                </select>
                <span className="text-term-caption-1 text-term-text-foot">
                  {t(`${harness}.expected`)} ·{' '}
                  {t(`${key}.policy.${fixture.expectedDecision}`)} ·{' '}
                  {t(`${key}.risk.${fixture.expectedRiskLevel}`)}
                </span>
              </label>
              <div className="flex flex-wrap items-center gap-8">
                <button
                  type="button"
                  className={cn(
                    button,
                    'bg-term-brand-default hover:bg-term-brand-4 disabled:bg-term-brand-disable disabled:text-term-title-1 disabled:opacity-100'
                  )}
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const request = await wallet.submitTerminalSigningFixture(
                        fixture.id,
                        'TerminalReview'
                      );
                      return request.requestId;
                    })
                  }
                >
                  {t(`${harness}.send`)}
                </button>
                <button
                  type="button"
                  className={button}
                  disabled={busy || !!handoffHint}
                  onClick={() => run(() => simulateHandoff(fixture.id))}
                >
                  {t(`${harness}.handoff`)}
                </button>
                {handoffHint && <span>{t(`${harness}.${handoffHint}`)}</span>}
              </div>
            </>
          ) : (
            <p role="status">
              {t(fixtures ? `${harness}.loadFailed` : `${key}.loading`)}
            </p>
          )}
          <div className="flex flex-wrap gap-8 border-t border-solid border-term-line pt-12">
            {boundaries.map((kind) => (
              <button
                key={kind}
                type="button"
                className={button}
                disabled={busy}
                onClick={() => run(() => simulateBoundary(kind))}
              >
                {t(`${harness}.${kind}`)}
              </button>
            ))}
            <button
              type="button"
              className={button}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const version = await wallet.bumpTerminalSigningPolicyVersion();
                  setFeedback(t(`${harness}.version`, { version }));
                })
              }
            >
              {t(`${harness}.bump`)}
            </button>
            <button
              type="button"
              className={cn(button, 'text-term-red-default')}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await wallet.resetTerminalSigningHarness();
                  setSelected('');
                  setFeedback(t(`${harness}.resetDone`));
                  return null;
                })
              }
            >
              {t(`${harness}.reset`)}
            </button>
          </div>
          {failed && (
            <p role="alert" className="text-term-red-default">
              {t(`${harness}.failed`)}
            </p>
          )}
          {feedback && <p role="status">{feedback}</p>}
        </div>
      )}
    </details>
  );
}
