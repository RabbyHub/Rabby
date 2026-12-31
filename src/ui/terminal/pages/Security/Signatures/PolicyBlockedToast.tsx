import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { RcIconCloseCC } from 'ui/assets/terminal';
import type { TerminalSigningRequestView } from '@/background/service/terminalSigning';
import eventBus from '@/eventBus';
import { useWallet } from '@/ui/utils/WalletContext';

const policyKey = 'page.terminal.security.signaturesPage.policy';
const AUTO_DISMISS_MS = 6000;

export function PolicyBlockedToast() {
  const { t } = useTranslation();
  const wallet = useWallet();
  const navigate = useNavigate();
  const [
    blockedRequest,
    setBlockedRequest,
  ] = useState<TerminalSigningRequestView>();
  const seenBlockedIdsRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    let active = true;

    const sync = async (isInitial: boolean) => {
      if (typeof wallet.getTerminalSigningRequests !== 'function') return;
      try {
        const list = await wallet.getTerminalSigningRequests();
        if (!active || !Array.isArray(list)) return;
        const blockedItems = list
          .filter((item) => item.status === 'blocked')
          .sort((a, b) => b.updatedAt - a.updatedAt);

        if (isInitial || seenBlockedIdsRef.current === null) {
          seenBlockedIdsRef.current = new Set(
            blockedItems.map((item) => item.requestId)
          );
          return;
        }

        const unseen = blockedItems.find(
          (item) => !seenBlockedIdsRef.current!.has(item.requestId)
        );
        for (const item of blockedItems) {
          seenBlockedIdsRef.current.add(item.requestId);
        }
        if (unseen) {
          setBlockedRequest(unseen);
        }
      } catch {
        // Ignore transient background errors; next update retries.
      }
    };

    void sync(true);
    const onUpdated = () => {
      void sync(false);
    };
    eventBus.addEventListener('terminalSigningUpdated', onUpdated);
    return () => {
      active = false;
      eventBus.removeEventListener('terminalSigningUpdated', onUpdated);
    };
  }, [wallet]);

  useEffect(() => {
    if (!blockedRequest) return;
    const timer = window.setTimeout(() => {
      setBlockedRequest(undefined);
    }, AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [blockedRequest]);

  if (!blockedRequest) return null;

  const reason =
    blockedRequest.confirmBlockedReason ?? blockedRequest.policyReasons[0];
  const fallback = t(`${policyKey}.deny`);
  const message =
    reason && /^[a-zA-Z]+$/.test(reason)
      ? t(`${policyKey}.reason.${reason}`, { defaultValue: fallback })
      : fallback;

  return (
    <div
      role="alert"
      data-testid="terminal-policy-blocked-toast"
      className="fixed top-20 left-1/2 z-50 w-[440px] max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-term-card border border-solid border-term-red-bg-2 bg-term-bg-1 p-12 font-term shadow-lg"
    >
      <div className="flex items-start gap-10 rounded-term-element bg-term-red-bg-1 px-12 py-10">
        <span
          aria-hidden="true"
          className="mt-2 h-8 w-8 shrink-0 rounded-full bg-term-red-default"
        />
        <div className="min-w-0 flex-1">
          <div className="text-term-body-14 font-bold text-term-red-default">
            {t(`${policyKey}.blockedToastTitle`)}
          </div>
          <p className="mt-4 mb-0 text-term-caption-1 font-normal text-term-text-body">
            {message}
          </p>
          <button
            type="button"
            onClick={() => {
              const id = blockedRequest.requestId;
              setBlockedRequest(undefined);
              navigate(
                `/security/signatures?requestId=${encodeURIComponent(id)}`
              );
            }}
            className="mt-6 cursor-pointer border-0 bg-transparent p-0 text-term-caption-1 font-medium text-term-brand-default underline hover:text-term-brand-4"
          >
            {t(`${policyKey}.viewDetails`)}
          </button>
        </div>
        <button
          type="button"
          aria-label={t('global.closeButton')}
          onClick={() => setBlockedRequest(undefined)}
          className="grid h-24 w-24 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
        >
          <RcIconCloseCC className="h-14 w-14" />
        </button>
      </div>
    </div>
  );
}
