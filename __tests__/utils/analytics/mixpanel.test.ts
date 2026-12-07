/**
 * @jest-environment jsdom
 */
import { randomUUID } from 'crypto';
import browser from 'webextension-polyfill';
import { MixpanelAnalytics } from '@/utils/analytics/mixpanel';
import { resetUserDataTrackingCache } from '@/utils/user-data-tracking';
import { getPageViewPath } from '@/ui/utils/ga-event';

const ADDRESS = '0x5853ed4f26a3fcea565b3fbc698bb19cdf6deb85';

describe('Mixpanel tracking', () => {
  const fetchMock = jest.fn();

  const sentEvents = () =>
    fetchMock.mock.calls.map(
      ([, init]) => JSON.parse(init.body.get('data'))[0]
    );

  beforeAll(() => {
    // jsdom lacks crypto.randomUUID; extension runtimes have it.
    Object.defineProperty(self.crypto, 'randomUUID', {
      value: randomUUID,
      configurable: true,
    });
  });

  beforeEach(async () => {
    resetUserDataTrackingCache();
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({});
    global.fetch = (fetchMock as unknown) as typeof fetch;
    await browser.storage.local.remove('mixpanelDistinctId');
    await browser.storage.local.set({
      preference: { userDataTrackingOptOut: false },
    });
  });

  test('sends nothing when the build has no token', async () => {
    await new MixpanelAnalytics(undefined).track('page_view');

    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('sends nothing when the user opted out', async () => {
    await browser.storage.local.set({
      preference: { userDataTrackingOptOut: true },
    });

    await new MixpanelAnalytics('test-token').track('page_view');

    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('posts the event to /track with a stable random distinct_id', async () => {
    const mixpanel = new MixpanelAnalytics('test-token');

    await mixpanel.track('Popup_NoMM', { event_category: 'User Active' });
    await mixpanel.track('Popup_NoMM', {
      event_category: 'User Active',
      token: 'other-token',
      distinct_id: ADDRESS,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.mixpanel.com/track');
    const init = fetchMock.mock.calls[0][1];
    expect(init.method).toBe('POST');
    expect(init.keepalive).toBe(true);
    // A form body: Mixpanel's CORS preflight rejects a JSON content type.
    expect(init.body).toBeInstanceOf(URLSearchParams);
    expect(init.headers).toBeUndefined();

    const [first, second] = sentEvents();
    expect(first.event).toBe('Popup_NoMM');
    expect(first.properties).toMatchObject({
      event_category: 'User Active',
      token: 'test-token',
      platform: 'extension',
    });
    expect(typeof first.properties.time).toBe('number');

    // Callers cannot override the token or the identity.
    expect(second.properties.token).toBe('test-token');
    expect(second.properties.distinct_id).toBe(first.properties.distinct_id);
    expect(first.properties.distinct_id).not.toBe(ADDRESS);

    const stored = await browser.storage.local.get('mixpanelDistinctId');
    expect(stored.mixpanelDistinctId).toBe(first.properties.distinct_id);

    expect(first.properties.$insert_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(second.properties.$insert_id).not.toBe(first.properties.$insert_id);
  });

  test('does not send the account in page_location', async () => {
    await new MixpanelAnalytics('test-token').track('page_view', {
      page_location: getPageViewPath(
        `#/settings/address-detail?address=${ADDRESS}&brandName=Ledger`
      ),
    });

    const body = fetchMock.mock.calls[0][1].body.get('data') as string;
    expect(sentEvents()[0].properties.page_location).toBe(
      '/settings/address-detail'
    );
    expect(body).not.toContain(ADDRESS);
    expect(body).not.toContain('Ledger');
  });

  test('swallows network errors', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    fetchMock.mockRejectedValue(new Error('offline'));

    await expect(
      new MixpanelAnalytics('test-token').track('page_view')
    ).resolves.toBeUndefined();

    consoleError.mockRestore();
  });
});
