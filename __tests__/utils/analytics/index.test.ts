import { track } from '@/utils/analytics';
import { ga4 } from '@/utils/analytics/ga4';
import { mixpanel } from '@/utils/analytics/mixpanel';

jest.mock('@/utils/analytics/ga4', () => ({
  ga4: { fireEvent: jest.fn(), firePageViewEvent: jest.fn() },
}));
jest.mock('@/utils/analytics/mixpanel', () => ({
  mixpanel: { track: jest.fn() },
}));

const fireEvent = ga4.fireEvent as jest.Mock;
const mixpanelTrack = mixpanel.track as jest.Mock;

// These tests are about track() itself, not one event, so they use
// properties no event has, through a loose signature.
const trackAnyEvent = (track as unknown) as (
  event: string,
  props: Record<string, string | number | boolean>
) => void;

// Mixed case, as checksummed addresses are.
const ADDRESS = '0x5853eD4f26A3fCeA565b3FBC698bb19cdF6DEB85';
const TX_HASH = `0x${'ab'.repeat(32)}`;

describe('analytics', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('track sends the event to Mixpanel only', () => {
    trackAnyEvent('Some_Event', { source: 'dashboard' });

    expect(mixpanelTrack).toHaveBeenCalledWith('Some_Event', {
      source: 'dashboard',
    });
    // GA4 events are sent from their own call sites.
    expect(fireEvent).not.toHaveBeenCalled();
  });

  test('redacts addresses and transaction hashes', () => {
    const props = {
      path: `/desktop/profile/${ADDRESS}`,
      note: `tx ${TX_HASH} done`,
      count: 3,
    };

    trackAnyEvent('Some_Event', props);

    expect(mixpanelTrack.mock.calls[0][1]).toEqual({
      path: '/desktop/profile/[redacted]',
      note: 'tx [redacted] done',
      count: 3,
    });
    // The caller's object is left alone.
    expect(props.path).toContain(ADDRESS);
  });

  // `yarn typecheck` enforces this; Jest only transpiles.
  test('accepts only events listed in AnalyticsEvents', () => {
    // @ts-expect-error GA4 event names are not Mixpanel events
    track('Popup_NoMM', { event_category: 'User Active' });
  });
});
