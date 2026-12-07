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

  test('track sends the same event to GA4 and Mixpanel', () => {
    track('Popup_NoMM', { event_category: 'User Active' });

    expect(fireEvent).toHaveBeenCalledWith('Popup_NoMM', {
      event_category: 'User Active',
    });
    expect(mixpanelTrack).toHaveBeenCalledWith('Popup_NoMM', {
      event_category: 'User Active',
    });
  });

  test('fields GA4 writes into its params do not reach Mixpanel', () => {
    fireEvent.mockImplementationOnce((_name, params) => {
      params.session_id = 'ga-session';
    });

    track('User_Enable_Pin', { event_category: 'User Enable' });

    expect(mixpanelTrack.mock.calls[0][1]).not.toHaveProperty('session_id');
  });

  test('redacts addresses and transaction hashes in every property', () => {
    const props = {
      event_label: `/desktop/profile/${ADDRESS}`,
      note: `tx ${TX_HASH} done`,
      count: 3,
    };

    track('RabbyWeb_PageView', props);

    const expected = {
      event_label: '/desktop/profile/[redacted]',
      note: 'tx [redacted] done',
      count: 3,
    };
    expect(fireEvent.mock.calls[0][1]).toEqual(expected);
    expect(mixpanelTrack.mock.calls[0][1]).toEqual(expected);
    // The caller's object is left alone.
    expect(props.event_label).toContain(ADDRESS);
  });

  test('trackPageView sends page_view to both vendors', () => {
    trackPageView('/settings/address-detail');

    expect(firePageViewEvent).toHaveBeenCalledWith({
      pageLocation: '/settings/address-detail',
    });
    expect(mixpanelTrack).toHaveBeenCalledWith('page_view', {
      page_location: '/settings/address-detail',
    });
  });

  test('trackPageView redacts an address in the path', () => {
    trackPageView(`/token/${ADDRESS}/detail`);

    expect(firePageViewEvent).toHaveBeenCalledWith({
      pageLocation: '/token/[redacted]/detail',
    });
    expect(mixpanelTrack).toHaveBeenCalledWith('page_view', {
      page_location: '/token/[redacted]/detail',
    });
  });

  test('event names are checked at compile time', () => {
    // @ts-expect-error not a known event
    track('Popup_Typo');
  });
});
