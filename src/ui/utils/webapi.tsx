import React from 'react';
import browser, { Tabs, Windows } from 'webextension-polyfill';
import { t } from 'i18next';
import { Button } from 'antd';
import { getUITypeName, WalletController, WalletControllerType } from './index';
import { getOriginFromUrl } from '@/utils';
import Modal from '../component/Modal';
import { ReactComponent as ExternalLinkAlert } from 'ui/assets/component/external-link-alert.svg';
import { getCurrentTab } from './currentTab';

export { getCurrentTab } from './currentTab';

export const getCurrentConnectSite = async (
  wallet: WalletController | WalletControllerType
) => {
  const tab = await getCurrentTab();
  if (tab?.id == null || !tab.url) return null;

  return (wallet as WalletControllerType).getCurrentConnectedSite(
    tab.id,
    getOriginFromUrl(tab.url)
  );
};

export const openInTab = async (
  url?: string,
  needClose = true
): Promise<Tabs.Tab> => {
  const tab = await browser.tabs.create({
    active: true,
    url,
  });

  const isDesktop = getUITypeName() === 'desktop';
  if (needClose && !isDesktop) window.close();

  return tab;
};

/**
 * Brings the Secure Terminal's tab to the front, or opens one if there is
 * none. Pass `{ newTab: true }` (e.g. for approval handoffs) to always open a
 * fresh tab without navigating away from an active Terminal or DApp tab.
 * Closes the popup like openInTab.
 */
export const openTerminalInTab = async (
  route?: string,
  options?: { newTab?: boolean }
) => {
  const base = browser.runtime.getURL('terminal.html');
  const url = route ? `${base}#${route}` : base;
  // Where the browser does not show this extension its own tabs' URLs, the
  // query finds nothing and a new tab opens.
  const [tab] = await browser.tabs
    .query({ url: `${base}*` })
    .catch(() => [] as Tabs.Tab[]);

  if (options?.newTab || tab?.id === undefined) {
    const created = await browser.tabs.create({
      active: true,
      url,
      ...(tab?.windowId !== undefined ? { windowId: tab.windowId } : {}),
    });
    const targetWindowId = created?.windowId ?? tab?.windowId;
    if (targetWindowId !== undefined) {
      await browser.windows
        .update(targetWindowId, { focused: true })
        .catch(() => undefined);
    }
  } else {
    await browser.tabs.update(tab.id, { active: true, ...(route && { url }) });
    if (tab.windowId !== undefined) {
      await browser.windows
        .update(tab.windowId, { focused: true })
        .catch(() => undefined);
    }
  }

  if (getUITypeName() !== 'desktop') window.close();
};

export const getCurrentWindow = async (): Promise<number | undefined> => {
  const { id } = await browser.windows.getCurrent({
    windowTypes: ['popup'],
  } as Windows.GetInfo);

  return id;
};

export const openInternalPageInTab = (
  path: string,
  useWebapi = true,
  needClose = true
) => {
  if (useWebapi) {
    openInTab(`./index.html#/${path}`, needClose);
  } else {
    window.open(`./index.html#/${path}`);
  }
};

export const TRUSTED_URLS = {
  chromeStoreUrl:
    'https://chromewebstore.google.com/detail/rabby-wallet/acmacodkjbdgmoleebolmdjonilkdbch',
  chromeStoreReviewsUrl:
    'https://chromewebstore.google.com/detail/rabby-wallet/acmacodkjbdgmoleebolmdjonilkdbch/reviews',
  // // notice, only logged google user can access this page
  // chromeStoreMyReviewUrl:
  //   'https://chromewebstore.google.com/detail/rabby-wallet/acmacodkjbdgmoleebolmdjonilkdbch/reviews/my-review',
};
export const openTrustedExternalWebsiteInTab = async (
  type: keyof typeof TRUSTED_URLS,
  needClose = false
) => {
  const url = TRUSTED_URLS[type];

  await browser.tabs.create({
    active: true,
    url,
  });
  if (needClose) window.close();
};

export const openExternalWebsiteInTab = async (
  url?: string,
  needClose = true
) => {
  return new Promise((resolve, reject) => {
    const modal = Modal.info({
      closable: true,
      className: 'external-link-alert-modal',
      content: (
        <div>
          <div className="flex justify-center mb-16">
            <ExternalLinkAlert className="w-[52px]" />
          </div>
          <h1 className="text-r-neutral-title1 text-center mb-8">
            {t('component.OpenExternalWebsiteModal.title')}
          </h1>
          <p className="text-r-neutral-body text-center text-15 mb-[52px]">
            {t('component.OpenExternalWebsiteModal.content')}
          </p>
          <div className="footer">
            <Button
              type="primary"
              block
              className="h-40 text-15 font-medium"
              onClick={async () => {
                const tab = await browser.tabs.create({
                  active: true,
                  url,
                });
                if (needClose) window.close();
                resolve(tab);
                modal.destroy();
              }}
            >
              {t('component.OpenExternalWebsiteModal.button')}
            </Button>
          </div>
        </div>
      ),
      onCancel() {
        reject('user cancel');
      },
    });
  });
};
