import { useEffect, useState } from 'react';
import { getErrorMessage } from '../../utils';

// Signing previews are ephemeral. Never expose a result from another set of inputs.
export function usePreview<T>(
  read: (() => Promise<T>) | undefined,
  delay = 0,
  refresh = 0
) {
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{
    read: typeof read;
    attempt: number;
    data?: T;
    error?: string;
  }>();
  useEffect(() => {
    if (!read) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load(get: () => Promise<T>) {
      try {
        const data = await get();
        if (active) setResult({ read: get, attempt, data });
      } catch (e) {
        if (active)
          setResult({
            read: get,
            attempt,
            error: getErrorMessage(e),
          });
      }
      if (active && refresh) timer = setTimeout(() => load(get), refresh);
    }
    if (delay) timer = setTimeout(() => load(read), delay);
    else void load(read);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [read, attempt, delay, refresh]);
  const current =
    result?.read === read && result?.attempt === attempt ? result : undefined;
  return {
    data: current?.data,
    error: current?.error,
    loading: !!read && !current,
    retry: () => retry((n) => n + 1),
  };
}
