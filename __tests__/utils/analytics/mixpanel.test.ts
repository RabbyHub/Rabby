/**
 * @jest-environment jsdom
 */
import { randomUUID } from 'crypto';
import i18n from 'i18next';
import browser from 'webextension-polyfill';
import {
  getClientProperties,
  MixpanelAnalytics,
} from '@/utils/analytics/mixpanel';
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
    // ip=1 turns on City and Country.
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://api.mixpanel.com/track?ip=1'
    );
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
      build_type: 'production',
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

  test('reads the distinct_id once, when created', async () => {
    const mixpanel = new MixpanelAnalytics('test-token');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const { mixpanelDistinctId } = await browser.storage.local.get(
      'mixpanelDistinctId'
    );
    expect(mixpanelDistinctId).toMatch(/^[0-9a-f-]{36}$/);

    // A click that closes the popup leaves no time for a storage read. Were
    // track() to read storage, it would create a new id here.
    await browser.storage.local.remove('mixpanelDistinctId');
    await mixpanel.track('page_view');

    expect(sentEvents()[0].properties.distinct_id).toBe(mixpanelDistinctId);
  });

  test('sends the language Rabby shows when the event fires', async () => {
    await i18n.init({ lng: 'en' });
    const mixpanel = new MixpanelAnalytics('test-token');
    await i18n.changeLanguage('zh-CN');

    await mixpanel.track('page_view', { app_language: 'ja' });

    // The switch made after the client was created, and not the caller's.
    expect(sentEvents()[0].properties.app_language).toBe('zh-CN');
  });

  test('marks events from debug packages', async () => {
    // The debug webpack config defines DEBUG, as it does for Sentry.
    process.env.DEBUG = 'true';
    try {
      await new MixpanelAnalytics('test-token').track('page_view');
    } finally {
      delete process.env.DEBUG;
    }

    expect(sentEvents()[0].properties.build_type).toBe('debug');
  });

  test('sends the OS and browser from the user agent', async () => {
    const userAgent = jest
      .spyOn(navigator, 'userAgent', 'get')
      .mockReturnValue(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
      );

    await new MixpanelAnalytics('test-token').track('page_view');

    expect(sentEvents()[0].properties).toMatchObject({
      $os: 'Mac OS X',
      $browser: 'Chrome',
      $browser_version: 131,
    });
    userAgent.mockRestore();
  });

  test.each([
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      { $os: 'Windows', $browser: 'Microsoft Edge', $browser_version: 131 },
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0',
      { $os: 'Windows', $browser: 'Opera', $browser_version: 115 },
    ],
    [
      'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
      { $os: 'Linux', $browser: 'Firefox', $browser_version: 133 },
    ],
    [
      'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      { $os: 'Chrome OS', $browser: 'Chrome', $browser_version: 131 },
    ],
    [
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      { $os: 'Android', $browser: 'Chrome', $browser_version: 131 },
    ],
    ['Mozilla/5.0 (darwin) AppleWebKit/537.36 (KHTML, like Gecko) jsdom', {}],
  ])('reads %s', (userAgent, expected) => {
    expect(getClientProperties(userAgent)).toEqual(expected);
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
