// The entry point for Mixpanel event reporting. Call sites import from here,
// never from ./mixpanel directly, so every event gets a checked name and the
// redaction below. GA4 is separate: its call sites use ./ga4 directly.
import { mixpanel } from './mixpanel';

// Event names track() accepts. Add new events here so typos fail to compile.
export type AnalyticsEvent =
  | 'RabbyWeb_PageView'
  | `Popup_${'HasMM' | 'NoMM'}`
  | `Request_${'HasMM' | 'NoMM'}`
  | `User_Enable_${'Pin' | 'unPin'}`;

type EventProps = Record<string, string | number | boolean | undefined>;

// Account addresses (40 hex digits) and transaction hashes (64) must never
// reach an analytics vendor. Call sites should not pass them; this catches any
// that slip through.
const HEX_ID_PATTERN = /0x[0-9a-f]{40,}/gi;

const redactString = (value: string) =>
  value.replace(HEX_ID_PATTERN, '[redacted]');

const redact = (props: EventProps): EventProps => {
  const redacted: EventProps = {};
  Object.entries(props).forEach(([key, value]) => {
    redacted[key] = typeof value === 'string' ? redactString(value) : value;
  });
  return redacted;
};

export const track = (event: AnalyticsEvent, props: EventProps = {}) => {
  mixpanel.track(event, redact(props));
};

// `path` should come from getPageViewPath(), which drops the query string.
export const trackPageView = (path: string) => {
  mixpanel.track('page_view', { page_location: redactString(path) });
};
