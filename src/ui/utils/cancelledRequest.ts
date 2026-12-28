import { isCancelledError } from 'ahooks';

/**
 * Since ahooks 3.10, a `runAsync` / `refreshAsync` call from `useRequest`
 * that is dropped rejects with `CancelledError` instead of never settling.
 * A call is dropped when its component unmounts, when `cancel()` runs, or
 * when a newer run of the same request supersedes it (a second click,
 * `refreshDeps`, `ready`, polling, debounce, throttle).
 *
 * A dropped call is not a failure: nothing went wrong, and the newer run, if
 * there is one, owns the result. Callers must not report it (no toast, no
 * Sentry, no unhandled rejection), and must not continue as if the request
 * had succeeded either, since it produced no result.
 *
 * Use one of these two, so cancellation handling stays greppable:
 * - `isCancelledError(e)` at the top of a `catch` that reports or recovers:
 *   `if (isCancelledError(e)) return;`
 * - `.catch(ignoreCancelledError)` at the end of a chain nobody awaits.
 */
export { isCancelledError };

/**
 * Terminal `.catch` handler for a `runAsync` / `refreshAsync` promise whose
 * result nothing reads: an event handler, an effect, a listener.
 *
 * Swallows `CancelledError` and rethrows every other error unchanged, so a
 * real failure still surfaces, as an unhandled rejection that Sentry
 * reports, exactly as it did without the `.catch`.
 *
 * On cancellation the chain resolves to `undefined`, so never put code that
 * uses the result after it.
 */
export const ignoreCancelledError = (error: unknown): void => {
  if (!isCancelledError(error)) {
    throw error;
  }
};
