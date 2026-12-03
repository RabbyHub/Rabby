import { useState } from 'react';
import { message } from 'antd';
import { useMemoizedFn } from 'ahooks';

/**
 * Wraps an async setting update with the pending flag and error toast every
 * settings switch uses. The returned `run` can be passed straight to a
 * Switch's `onChange`.
 */
export const useAsyncSwitch = <Args extends unknown[]>(
  action: (...args: Args) => unknown
) => {
  const [pending, setPending] = useState(false);

  const run = useMemoizedFn(async (...args: Args) => {
    try {
      setPending(true);
      await action(...args);
    } catch (error) {
      message.error((error as Error)?.message || 'Failed to update setting');
    } finally {
      setPending(false);
    }
  });

  return [pending, run] as const;
};
