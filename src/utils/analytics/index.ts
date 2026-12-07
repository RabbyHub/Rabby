// The entry point for event reporting. Call sites import from here, never from
// ./ga4 or ./mixpanel directly, so every event gets the same names and the
// redaction below.
import { ga4 } from './ga4';
import { mixpanel } from './mixpanel';

// Every event Rabby reports. Add new events here so both vendors get the same
// names, and typos fail to compile.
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
  const safeProps = redact(props);
  // ga4.fireEvent writes session_id and engagement_time_msec into the object
  // it receives, so it gets its own copy.
  ga4.fireEvent(event, { ...safeProps });
  mixpanel.track(event, safeProps);
};

// `path` should come from getPageViewPath(), which drops the query string.
export const trackPageView = (path: string) => {
  const pageLocation = redactString(path);
  ga4.firePageViewEvent({ pageLocation });
  mixpanel.track('page_view', { page_location: pageLocation });
};
