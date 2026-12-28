import Browser from 'webextension-polyfill';
import i18n from 'i18next';
import { getSentryEnv } from '@/utils/env';
import { shouldReportUserBehaviorData } from '@/utils/user-data-tracking';

// Injected at build time. Builds without it send nothing.
const MIXPANEL_TOKEN = process.env.RABBY_MIXPANEL_TOKEN;

// Plain HTTP ingestion instead of mixpanel-browser: the SDK needs a DOM, so it
// cannot run in the MV3 service worker, and it loads modules from Mixpanel's
// CDN, which MV3 forbids. This host is for US-resident projects; EU and India
// projects use api-eu.mixpanel.com and api-in.mixpanel.com.
// ip=1 has Mixpanel derive City, Region and Country from the request's IP
// address, as the SDK does by default. Mixpanel does not store the address.
const TRACK_ENDPOINT = 'https://api.mixpanel.com/track?ip=1';

const DISTINCT_ID_STORAGE_KEY = 'mixpanelDistinctId';

type EventProperties = Record<string, string | number | boolean | undefined>;

// First match wins. Android user agents also contain "Linux".
const OPERATING_SYSTEMS: Array<[string, RegExp]> = [
  ['Windows', /Windows/],
  ['Android', /Android/],
  ['Chrome OS', /CrOS/],
  ['Mac OS X', /Mac/],
  ['Linux', /Linux/],
];

// First match wins. Edge and Opera user agents also contain "Chrome/".
const BROWSERS: Array<[string, RegExp]> = [
  ['Opera', /OPR\/(\d+)/],
  ['Microsoft Edge', /Edg\/(\d+)/],
  ['Firefox', /Firefox\/(\d+)/],
  ['Chrome', /Chrome\/(\d+)/],
];

// /track does not read the User-Agent header, so the client sends these, as
// the SDK does. The names match the SDK's so reports group them the same way.
export const getClientProperties = (userAgent: string) => {
  const properties: EventProperties = {};
  const os = OPERATING_SYSTEMS.find(([, pattern]) => pattern.test(userAgent));
  if (os) {
    properties.$os = os[0];
  }
  for (const [name, pattern] of BROWSERS) {
    const match = userAgent.match(pattern);
    if (match) {
      properties.$browser = name;
      properties.$browser_version = Number(match[1]);
      break;
    }
  }
  return properties;
};

export class MixpanelAnalytics {
  private token?: string;

  private distinctId?: Promise<string>;

  constructor(token?: string) {
    this.token = token;
    if (token) {
      // Many popup clicks close the popup right after calling track(). With
      // the id already read, track() calls fetch() before the popup closes;
      // a storage read at click time would still be pending when it does.
      this.getDistinctId().catch(() => undefined);
    }
  }

  private getDistinctId(): Promise<string> {
    if (!this.distinctId) {
      this.distinctId = this.getOrCreateDistinctId().catch((e) => {
        // Try storage again on the next event.
        this.distinctId = undefined;
        throw e;
      });
    }
    return this.distinctId;
  }

  // A random id that lasts as long as the extension is installed. It must
  // never be derived from an account address.
  private async getOrCreateDistinctId(): Promise<string> {
    const stored = await Browser.storage.local.get(DISTINCT_ID_STORAGE_KEY);
    if (stored[DISTINCT_ID_STORAGE_KEY]) {
      return stored[DISTINCT_ID_STORAGE_KEY];
    }
    const distinctId = self.crypto.randomUUID();
    await Browser.storage.local.set({ [DISTINCT_ID_STORAGE_KEY]: distinctId });
    return distinctId;
  }

  async track(name: string, properties: EventProperties = {}) {
    const time = Date.now();
    if (!this.token || !(await shouldReportUserBehaviorData())) {
      return;
    }

    try {
      const events = [
        {
          event: name,
          properties: {
            ...properties,
            ...getClientProperties(navigator.userAgent),
            token: this.token,
            distinct_id: await this.getDistinctId(),
            time,
            $insert_id: self.crypto.randomUUID(),
            platform: 'extension',
            extension_version: process.env.release || '0.0.0',
            // The language Rabby shows, a code from _raw/locales/index.json.
            // Read from i18next, not storage: the UI and the background
            // service set it to the saved locale before anything tracks, and
            // a storage read could not finish before the popup closes.
            app_language: i18n.language,
            // production, debug or development, as Sentry's environment.
            // Debug packages share the production token, so this is what
            // keeps their events apart.
            build_type: getSentryEnv(),
          },
        },
      ];
      await fetch(TRACK_ENDPOINT, {
        method: 'POST',
        // A form body needs no CORS preflight. Mixpanel's preflight allows no
        // request headers, so a JSON content type fails wherever CORS applies.
        body: new URLSearchParams({ data: JSON.stringify(events) }),
        // Lets the request finish after the popup or a notification closes.
        keepalive: true,
      });
    } catch (e) {
      console.error('Mixpanel request failed with an exception', e);
    }
  }
}

export const mixpanel = new MixpanelAnalytics(MIXPANEL_TOKEN);
