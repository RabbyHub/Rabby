// Share of page loads that send the bootstrap diagnostics (`bootstrap timeout`
// and the two `bootstrap recovered ...` messages) to Sentry. At full rate they
// were a quarter of all events. Reports carry it as the `sample_rate` tag, so
// counts can be scaled back up.
export const BOOTSTRAP_REPORT_SAMPLE_RATE = 0.2;

// Counts Reload clicks on the timeout fallback until a later bootstrap
// succeeds. `runtime.reload()` tears the page down before a Sentry request can
// flush, so the outcome is reported by the next UI page that boots instead.
// localStorage (not `browser.storage`) because it survives the reload and still
// works when the page's extension context is already invalidated.
const BOOTSTRAP_RELOAD_KEY = 'bootstrapReload';

export type BootstrapReloadRecord = {
  attempts: number;
  lastReloadAt: number;
  lastReloadError?: string;
  // Whether the page that clicked Reload was sampled. The pages that follow
  // keep its decision, so one incident is reported in full or not at all.
  sampled?: boolean;
};

export const readBootstrapReload = (): BootstrapReloadRecord | null => {
  try {
    const raw = localStorage.getItem(BOOTSTRAP_RELOAD_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const writeBootstrapReload = (record: BootstrapReloadRecord | null) => {
  try {
    if (record) {
      localStorage.setItem(BOOTSTRAP_RELOAD_KEY, JSON.stringify(record));
    } else {
      localStorage.removeItem(BOOTSTRAP_RELOAD_KEY);
    }
  } catch {
    // Diagnostics only; never block the reload on storage.
  }
};

/**
 * Decides once per page whether its bootstrap diagnostics are reported, so a
 * page's `bootstrap timeout` and its `bootstrap recovered after timeout` are
 * kept or dropped together. A page opened by a Reload from the fallback keeps
 * the decision of the page that clicked it.
 */
export const shouldReportBootstrap = (
  reload: BootstrapReloadRecord | null = readBootstrapReload(),
  random: () => number = Math.random
) =>
  typeof reload?.sampled === 'boolean'
    ? reload.sampled
    : random() < BOOTSTRAP_REPORT_SAMPLE_RATE;
