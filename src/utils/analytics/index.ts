// The entry point for Mixpanel event reporting. Call sites import from here,
// never from ./mixpanel directly, so every event gets checked names and
// properties and the redaction below. GA4 is separate: its call sites use
// ./ga4 directly, with their own event names.
import { mixpanel } from './mixpanel';

type EventProps = Record<string, string | number | boolean | undefined>;

// Fails to compile if an event's properties are not EventProps.
type EventMap<T extends Record<string, EventProps>> = T;

// A click on an entry of the home page. Sent through trackHomeEntryClick in
// src/ui/views/Dashboard, which lists the entries.
type HomeEntryClicked = {
  screen_id: 'home';
  entry_section:
    | 'header'
    | 'balance_card'
    | 'features'
    | 'features_web_entry'
    | 'bottom_bar';
  entry_id: string;
  entry_name: string;
  balance_visibility_after?: 'visible' | 'hidden';
  dapp_origin?: string;
};

// Every event track() accepts, with the properties it must carry. Add new
// events here; a missing, misspelled or extra property fails to compile. Put
// what varies in a property, not the event name.
export type AnalyticsEvents = EventMap<{
  home_entry_clicked: HomeEntryClicked;
}>;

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
