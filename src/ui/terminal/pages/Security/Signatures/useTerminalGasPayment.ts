import { useEffect, useState } from 'react';
import type {
  TerminalGasOverride,
  TerminalGasQuote,
  TerminalSigningRequestView,
} from '@/background/service/terminalSigning';
import { useWallet } from '@/ui/utils/WalletContext';

type Method = 'native' | 'gasAccount' | 'gasless';
export function useTerminalGasPayment(
  request: TerminalSigningRequestView,
  enabled: boolean,
  gas: TerminalGasOverride | undefined,
  short: boolean
) {
  const wallet = useWallet();
  const ref = request.activeApproval;
  const available =
    enabled &&
    request.scope === 'external' &&
    request.executionMode === 'live' &&
    ref?.approvalComponent === 'TerminalReview';
  const [refresh, reload] = useState(0);
  const [choice, choose] = useState<{ id: string; method: Method }>();
  const [response, setResponse] = useState<{
    key: string;
    quote?: TerminalGasQuote;
  }>();
  const id = ref?.approvalId || '';
  const key = JSON.stringify([ref, gas, refresh]);
  const canQuote =
    available && !!gas && typeof wallet.quoteTerminalGas === 'function';
  useEffect(() => {
    if (!canQuote) return;
    let active = true;
    const [approval, override] = JSON.parse(key);
    const timer = setTimeout(async () => {
      try {
        const quote = await wallet.quoteTerminalGas(approval, override);
        if (active) setResponse({ key, quote });
      } catch {
        if (active)
          setResponse({
            key,
            quote: {
              id: '',
              status: 'unavailable',
              free: false,
              reason: 'connection',
            },
          });
      }
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [wallet, key, canQuote]);
  useEffect(() => {
    if (!available) return;
    const refreshQuote = () => reload((v) => v + 1);
    window.addEventListener('focus', refreshQuote);
    return () => window.removeEventListener('focus', refreshQuote);
  }, [available]);
  const quote = canQuote && response?.key === key ? response.quote : undefined;
  const pending = canQuote && response?.key !== key;
  const manual = choice?.id === id ? choice.method : undefined;
  const method: Method =
    manual ??
    (short && quote?.status === 'ready' && !quote.free
      ? 'gasAccount'
      : 'native');
  const valid =
    method === 'native'
      ? !short
      : !!quote?.id &&
        (method === 'gasAccount' ? quote.status === 'ready' : quote.free);
  return {
    available,
    quote,
    method,
    pending,
    valid,
    select: (method: Method) => choose({ id, method }),
    retry: () => reload((v) => v + 1),
    payment:
      available && valid && method === 'native'
        ? { method: 'native' as const }
        : method !== 'native' && valid && quote
        ? { method, quoteId: quote.id }
        : undefined,
  };
}
