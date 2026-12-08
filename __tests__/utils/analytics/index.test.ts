import { track, trackPageView } from '@/utils/analytics';
import { ga4 } from '@/utils/analytics/ga4';
import { mixpanel } from '@/utils/analytics/mixpanel';

jest.mock('@/utils/analytics/ga4', () => ({
  ga4: { fireEvent: jest.fn(), firePageViewEvent: jest.fn() },
}));
jest.mock('@/utils/analytics/mixpanel', () => ({
  mixpanel: { track: jest.fn() },
}));

const fireEvent = ga4.fireEvent as jest.Mock;
const firePageViewEvent = ga4.firePageViewEvent as jest.Mock;
const mixpanelTrack = mixpanel.track as jest.Mock;

// Mixed case, as checksummed addresses are.
const ADDRESS = '0x5853eD4f26A3fCeA565b3FBC698bb19cdF6DEB85';
const TX_HASH = `0x${'ab'.repeat(32)}`;

describe('analytics', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('track sends the event to Mixpanel only', () => {
    track('Popup_NoMM', { event_category: 'User Active' });

    expect(mixpanelTrack).toHaveBeenCalledWith('Popup_NoMM', {
      event_category: 'User Active',
    });
    // GA4 events are sent from their own call sites.
    expect(fireEvent).not.toHaveBeenCalled();
  });

  test('redacts addresses and transaction hashes in every property', () => {
    const props = {
      event_label: `/desktop/profile/${ADDRESS}`,
      note: `tx ${TX_HASH} done`,
      count: 3,
    };

    track('RabbyWeb_PageView', props);

    expect(mixpanelTrack.mock.calls[0][1]).toEqual({
      event_label: '/desktop/profile/[redacted]',
      note: 'tx [redacted] done',
      count: 3,
    });
    // The caller's object is left alone.
    expect(props.event_label).toContain(ADDRESS);
  });

  test('trackPageView sends page_view to Mixpanel only', () => {
    trackPageView('/settings/address-detail');

    expect(mixpanelTrack).toHaveBeenCalledWith('page_view', {
      page_location: '/settings/address-detail',
    });
    expect(firePageViewEvent).not.toHaveBeenCalled();
  });

  test('trackPageView redacts an address in the path', () => {
    trackPageView(`/token/${ADDRESS}/detail`);

    expect(mixpanelTrack).toHaveBeenCalledWith('page_view', {
      page_location: '/token/[redacted]/detail',
    });
  });

  test('event names are checked at compile time', () => {
    // @ts-expect-error not a known event
    track('Popup_Typo');
  });
});
