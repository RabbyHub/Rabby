import React, { useCallback, useEffect, useState } from 'react';
import { Button, Input, Modal, message } from 'antd';
import type { SnapdomOptions, SnapdomPlugin } from '@zumer/snapdom';
import { useRequest } from 'ahooks';
import browser from 'webextension-polyfill';
import { getUITypeName, getUiType, useWallet } from '@/ui/utils';
import {
  SCREENSHOT_CONTEXT_MENU_CLICKED,
  SCREENSHOT_FEEDBACK_ENTRY_CLICKED,
} from '@/constant/screenshot';
import clsx from 'clsx';
import Checkbox from '@/ui/component/Checkbox';
import { useScreenshotFeedbacks } from './hooks';
import { useTranslation } from 'react-i18next';

const SCREENSHOT_MODAL_Z_INDEX = 2147483647;
const VIRTUOSO_VIEWPORT_SELECTOR =
  '[data-virtuoso-scroller="true"] [data-viewport-type="element"]';

const fixVirtuosoSnapshotPlugin: SnapdomPlugin = {
  name: 'fix-virtuoso-snapshot',
  afterClone({ clone }) {
    clone?.querySelectorAll(VIRTUOSO_VIEWPORT_SELECTOR).forEach((node) => {
      if (node instanceof HTMLElement) {
        node.style.top = '0px';
      }
    });
  },
};

const waitForPaint = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve());
    });
  });

const captureVisibleTab = async () => {
  const currentWindow = await browser.windows.getCurrent();
  return browser.tabs.captureVisibleTab(currentWindow.id, {
    format: 'png',
  });
};

const getViewportSize = () => {
  return {
    height: document.documentElement.clientHeight || window.innerHeight,
    width: document.documentElement.clientWidth || window.innerWidth,
  };
};

const getSnapdomOptions = (viewport: {
  height: number;
  width: number;
}): SnapdomOptions => ({
  backgroundColor: getComputedStyle(document.body).backgroundColor,
  dpr: window.devicePixelRatio,
  embedFonts: true,
  excludeFonts: {
    domains: ['fonts.gstatic.com'],
    families: ['Noto Sans JP'],
  },
  fast: true,
  height: viewport.height,
  width: viewport.width,
  exclude: ['.ant-drawer:not(.ant-drawer-open)', '.hidden'],
  excludeMode: 'remove',
  plugins: [fixVirtuosoSnapshotPlugin],
});

const captureBySnapdom = async () => {
  const { snapdom } = await import('@zumer/snapdom');
  const viewport = getViewportSize();
  const captureTarget = document.documentElement;
  const snapdomOptions = getSnapdomOptions(viewport);

  const image = await snapdom.toPng(captureTarget, snapdomOptions);

  return image.src;
};

const captureScreenshot = async () => {
  const uiType = getUiType();

  if (uiType.isPop) {
    return captureBySnapdom();
  }

  return captureVisibleTab().catch(() => {
    return captureBySnapdom();
  });
};

const isCurrentScreenshotTarget = (pageUrl?: string) => {
  return !pageUrl || window.location.href.startsWith(pageUrl);
};

const dataUrlToFile = async (dataUrl: string, filename: string) => {
  const response = await fetch(dataUrl);
  const blob = await response.blob();

  return new File([blob], filename, { type: blob.type || 'image/png' });
};

const uploadScreenshot = async (screenshot: string) => {
  const formData = new FormData();
  const file = await dataUrlToFile(
    screenshot,
    `rabby-screenshot-${Date.now()}.png`
  );

  formData.append('file', file);

  const response = await fetch('https://api.rabby.io/v1/feedback/app/upload', {
    body: formData,
    method: 'POST',
  });

  if (!response.ok) {
    throw new Error('Failed to upload screenshot');
  }

  const result = await response.json();
  const imageUrl = result.image_url;

  if (!imageUrl) {
    throw new Error('Invalid screenshot upload response');
  }

  return imageUrl;
};

const getScreenshotFeedbackUserAgentData = async () => {
  const userAgentData = (window.navigator as any).userAgentData;

  if (!userAgentData) return undefined;

  try {
    const highEntropyValues =
      (await userAgentData.getHighEntropyValues?.([
        'fullVersionList',
        'platform',
        'platformVersion',
        'uaFullVersion',
      ])) || {};

    return {
      brands: userAgentData.brands,
      fullVersionList: highEntropyValues.fullVersionList,
      mobile: userAgentData.mobile,
      platform: highEntropyValues.platform || userAgentData.platform,
      platformVersion: highEntropyValues.platformVersion,
      uaFullVersion: highEntropyValues.uaFullVersion,
    };
  } catch (error) {
    return {
      brands: userAgentData.brands,
      mobile: userAgentData.mobile,
      platform: userAgentData.platform,
    };
  }
};

const getScreenshotFeedbackPageInfo = async () => {
  return {
    uiType: getUITypeName(),
    pageUrl: window.location.href,
    routePath: `${window.location.pathname}${window.location.search}${window.location.hash}`,
    userAgent: window.navigator.userAgent,
    userAgentData: await getScreenshotFeedbackUserAgentData(),
    language: window.navigator.language,
    platform: window.navigator.platform,
    viewport: {
      width: window.innerWidth,
      height: window.innerHeight,
      dpr: window.devicePixelRatio,
    },
    screen: {
      width: window.screen.width,
      height: window.screen.height,
      availWidth: window.screen.availWidth,
      availHeight: window.screen.availHeight,
    },
  };
};

type SubmitScreenshotFeedbackParams = {
  description: string;
  screenshot: string;
  includeAddress: boolean;
};

export const ScreenshotContextMenu = () => {
  const wallet = useWallet();
  const { onFeedbackSubmitted } = useScreenshotFeedbacks();
  const [screenshot, setScreenshot] = useState('');
  const [modalVisible, setModalVisible] = useState(false);
  const [description, setDescription] = useState('');
  const [includeAddress, setIncludeAddress] = useState(false);
  const { t } = useTranslation();

  const { loading: submitting, run: submitFeedback } = useRequest(
    async (params: SubmitScreenshotFeedbackParams) => {
      const imageUrl = await uploadScreenshot(params.screenshot);

      return wallet.postUserFeedback({
        content: params.description,
        image: imageUrl,
        pageInfo: await getScreenshotFeedbackPageInfo(),
        includeAddress: params.includeAddress,
      });
    },
    {
      manual: true,
      onError(error) {
        console.error('Failed to submit feedback', error);
        message.error(error?.message || 'Failed to submit feedback');
      },
      onSuccess(feedback) {
        if (feedback?.id) {
          onFeedbackSubmitted(feedback);
        }
        console.log('Feedback submitted successfully');
        message.success('Feedback submitted');
        setModalVisible(false);
      },
    }
  );

  const getRememberedShareAddress = useCallback(async () => {
    try {
      return (await wallet.getScreenshotShareAddress()) === true;
    } catch (error) {
      console.error('Failed to read share address preference', error);
      // Fail closed: an unreadable preference may hide a saved opt-out.
      return false;
    }
  }, [wallet]);

  const handleIncludeAddressChange = useCallback(
    async (checked: boolean) => {
      setIncludeAddress(checked);
      try {
        await wallet.setScreenshotShareAddress(checked);
      } catch (error) {
        console.error('Failed to save share address preference', error);
      }
    },
    [wallet]
  );

  const handleCapture = useCallback(async () => {
    await waitForPaint();

    const [dataUrl, shareAddress] = await Promise.all([
      captureScreenshot(),
      getRememberedShareAddress(),
    ]);

    setScreenshot(dataUrl);
    setDescription('');
    setIncludeAddress(shareAddress);
    setModalVisible(true);
  }, [getRememberedShareAddress]);

  const handleCancel = useCallback(() => {
    setModalVisible(false);
  }, []);

  const handleConfirm = useCallback(() => {
    if (!screenshot || !description.trim() || submitting) {
      return;
    }

    submitFeedback({
      description: description.trim(),
      screenshot,
      includeAddress,
    });
  }, [description, includeAddress, screenshot, submitFeedback, submitting]);

  useEffect(() => {
    const uiType = getUiType();
    const isScreenshotTarget =
      uiType.isPop || uiType.isNotification || uiType.isTab || uiType.isDesktop;

    if (!isScreenshotTarget) return;

    const onMessage = (message) => {
      if (message?.type !== SCREENSHOT_CONTEXT_MENU_CLICKED) return;
      if (!isCurrentScreenshotTarget(message.pageUrl)) return;

      handleCapture();
    };

    // Reading `runtime.onMessage` throws once the extension context is
    // invalidated (extension reloaded or updated while this page is open).
    // Screenshot feedback is optional, so never let that crash the app root.
    try {
      browser.runtime.onMessage.addListener(onMessage);
    } catch (e) {
      console.error('[ScreenshotContextMenu] failed to listen to runtime', e);
    }
    window.addEventListener(SCREENSHOT_FEEDBACK_ENTRY_CLICKED, handleCapture);

    return () => {
      try {
        browser.runtime.onMessage.removeListener(onMessage);
      } catch (e) {
        // Same invalidated context; there is no listener left to remove.
      }
      window.removeEventListener(
        SCREENSHOT_FEEDBACK_ENTRY_CLICKED,
        handleCapture
      );
    };
  }, [handleCapture]);

  useEffect(() => {
    if (!modalVisible) {
      setScreenshot('');
      setDescription('');
      setIncludeAddress(false);
    }
  }, [modalVisible]);

  return (
    <>
      <Modal
        centered
        className="rabby-screenshot-modal modal-support-darkmode"
        footer={false}
        open={modalVisible}
        width={360}
        zIndex={SCREENSHOT_MODAL_Z_INDEX}
        onCancel={handleCancel}
        closable={false}
        styles={{ body: { padding: 0 } }}
        destroyOnHidden
      >
        <div className="flex flex-col h-[500px]">
          <header className="px-[20px]">
            <h2 className="text-center text-[20px] leading-[24px] font-medium text-r-neutral-title1 py-[16px]">
              {t('component.screenshotModal.title')}
            </h2>
          </header>
          <main className="min-h-0 flex-1 px-[20px] flex flex-col pb-[12px]">
            {screenshot ? (
              <div className="rounded-[8px] border-[1px] border-rabby-neutral-line mb-[16px]">
                <img
                  className="w-full h-[240px] object-contain"
                  src={screenshot}
                  alt="Rabby popup screenshot"
                />
              </div>
            ) : null}
            <Input.TextArea
              placeholder={t('component.screenshotModal.placeholderRequired')}
              value={description}
              autoFocus
              maxLength={300}
              className="resize-none bg-r-neutral-bg-2 text-r-neutral-title1 min-h-0 flex-1"
              onChange={(event) => setDescription(event.target.value)}
            />
            <div className="flex items-center justify-center mt-[8px]">
              <Checkbox
                checked={includeAddress}
                type="square"
                onChange={handleIncludeAddressChange}
                unCheckBackground="transparent"
                width="12px"
                height="12px"
                className="max-w-full [&>.rabby-checkbox\_\_label]:min-w-0"
                checkBoxClassName={clsx(
                  'rounded-[2px] border border-solid shrink-0',
                  !includeAddress
                    ? 'border-rabby-neutral-foot'
                    : 'border-rabby-blue-default'
                )}
                checkIcon={
                  includeAddress ? (
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                      <rect
                        width="14"
                        height="14"
                        rx="2"
                        fill="var(--r-blue-default, #4c65ff)"
                      />
                      <path
                        d="M3 7L5.66667 10L11 4"
                        stroke="white"
                        strokeWidth="1.25"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  ) : null
                }
              >
                <div className="text-rabby-neutral-body text-[12px] leading-[14px] truncate min-w-0">
                  {t('component.screenshotModal.includeAddress')}
                </div>
              </Checkbox>
            </div>
          </main>
          <footer
            className={clsx(
              'flex items-center justify-center gap-[12px]',
              'py-[16px] px-[20px] border-t-[0.5px] border-rabby-neutral-line'
            )}
          >
            <button
              onClick={handleCancel}
              type="button"
              className={clsx(
                'w-1/2 h-[48px] border-[1px] border-r-blue-default text-r-blue-default',
                'hover:bg-r-blue-light-1 active:bg-r-neutral-black/10',
                'rounded-[8px]',
                'before:content-none',
                'z-10',
                'flex items-center justify-center gap-2'
              )}
            >
              {t('global.Cancel')}
            </button>
            <Button
              type="primary"
              block
              className="w-1/2 h-[48px]"
              onClick={handleConfirm}
              loading={submitting}
              disabled={!screenshot || !description.trim()}
            >
              {t('global.Submit')}
            </Button>
          </footer>
        </div>
      </Modal>
    </>
  );
};

export default ScreenshotContextMenu;
