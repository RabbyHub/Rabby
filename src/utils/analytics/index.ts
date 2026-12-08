// The entry point for Mixpanel event reporting. Call sites import from here,
// never from ./mixpanel directly, so every event gets checked names and
// properties and the redaction below. GA4 is separate: its call sites use
// ./ga4 directly.
import { mixpanel } from './mixpanel';

type EventProps = Record<string, string | number | boolean | undefined>;

// Fails to compile if an event's properties are not EventProps.
type EventMap<T extends Record<string, EventProps>> = T;

// Every event track() accepts, with the properties it must carry. Add new
// events here; a missing, misspelled or extra property fails to compile. Put
// what varies in a property, not the event name.
export type AnalyticsEvents = EventMap<
  {
    page_view: { page_location: string };
    RabbyWeb_PageView: {
      event_category: 'RabbyWeb_Active';
      event_label: string;
    };
  } & Record<
    `${'Popup' | 'Request'}_${'HasMM' | 'NoMM'}`,
    { event_category: 'User Active' }
  > &
    Record<`User_Enable_${'Pin' | 'unPin'}`, { event_category: 'User Enable' }>
>;

export type AnalyticsEvent = keyof AnalyticsEvents;

// Account addresses (40 hex digits) and transaction hashes (64) must never
// reach an analytics vendor. Call sites should not pass them; this catches any
// that slip through.
const HEX_ID_PATTERN = /0x[0-9a-f]{40,}/gi;

const redact = (props: EventProps): EventProps => {
  const redacted: EventProps = {};
  Object.entries(props).forEach(([key, value]) => {
    redacted[key] =
      typeof value === 'string'
        ? value.replace(HEX_ID_PATTERN, '[redacted]')
        : value;
  });
  return redacted;
};

export const track = <E extends AnalyticsEvent>(
  event: E,
  props: AnalyticsEvents[E]
) => {
  mixpanel.track(event, redact(props));
};

// `path` should come from getPageViewPath(), which drops the query string.
export const trackPageView = (path: string) => {
  track('page_view', { page_location: path });
};
