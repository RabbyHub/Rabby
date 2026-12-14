import React, { useRef, useState } from 'react';
import { Button, message } from 'antd';
import { useTranslation } from 'react-i18next';
import {
  selectExtensionUpdateLevel,
  useExtensionUpdateStore,
} from '@/ui/state/extensionUpdate';
import Logo from '@/ui/assets/settings/update/logo.svg';
import Glow from '@/ui/assets/settings/update/glow.svg';
import Close from '@/ui/assets/settings/update/close.svg';
import Dot from '@/ui/assets/settings/update/dot.svg';
import { cn } from '@/ui/utils/cn';

export const ExtensionUpdateCard = ({
  version,
  changelog,
  onUpdate,
  variant = 'card',
  onClose,
}: {
  version: string;
  changelog: string;
  onUpdate: () => Promise<void>;
  variant?: 'card' | 'dialog';
  onClose?: () => void;
}) => {
  const { t, i18n } = useTranslation();
  const level = useExtensionUpdateStore(selectExtensionUpdateLevel);
  const [dismissedVersion, setDismissedVersion] = useState<string>();
  const [updating, setUpdating] = useState(false);
  const pending = useRef(false);
  const defaultChangelog =
    i18n.language.toLowerCase() === 'zh-cn'
      ? '- 修复了一些已知问题'
      : '- Fixed some bugs and optimized user experience';
  const changelogContent = changelog?.trim() ? changelog : defaultChangelog;

  if (dismissedVersion === version) return null;

  // The `extension-update-card-*` class names are hooks for tests only.
  const isDialog = variant === 'dialog';

  const handleUpdate = async () => {
    if (pending.current) return;
    pending.current = true;
    setUpdating(true);
    try {
      await onUpdate();
    } catch (error) {
      message.error(
        (error as Error)?.message ||
          t('page.dashboard.settings.updateCard.error')
      );
    } finally {
      pending.current = false;
      setUpdating(false);
    }
  };

  return (
    <section
      className={cn(
        `extension-update-card extension-update-card-${variant}`,
        'relative overflow-hidden bg-r-neutral-card-1 text-r-neutral-title-1',
        isDialog
          ? 'm-0 p-20 rounded-[8px]'
          : 'mb-16 px-20 py-16 rounded-[16px_16px_8px_8px]'
      )}
      aria-label={t('page.dashboard.settings.updateCard.title')}
    >
      <img
        className="absolute left-[-591px] top-[-461px] w-[1186px] h-[1211px] max-w-none pointer-events-none"
        src={Glow}
        alt=""
      />
      {variant === 'card' && (
        <img
          className="extension-update-card-logo absolute right-[-6px] bottom-[-2px] w-[91px] h-[84px] -rotate-[8.45deg] opacity-5 pointer-events-none"
          src={Logo}
          alt=""
        />
      )}
      {(variant === 'dialog' || level !== 4) && (
        <button
          type="button"
          className={cn(
            'extension-update-card-close',
            'absolute z-1 right-16 p-4 border-0 border-none rounded-[4px] bg-transparent cursor-pointer',
            'focus-visible:outline-2 focus-visible:outline-r-blue-default',
            isDialog ? 'top-16' : 'top-12'
          )}
          aria-label={t('page.dashboard.settings.updateCard.dismiss')}
          onClick={() => (onClose ? onClose() : setDismissedVersion(version))}
        >
          <img src={Close} width={16} height={16} alt="" />
        </button>
      )}
      <div
        className={cn(
          'relative flex flex-col items-start',
          isDialog ? 'w-full gap-12' : 'gap-8'
        )}
      >
        <div>
          <div
            className={cn(
              'pr-20 font-bold',
              isDialog ? 'text-[16px] leading-[19px]' : 'text-14 leading-[17px]'
            )}
          >
            {t('page.dashboard.settings.updateCard.title')}
          </div>
          <div
            className={cn(
              'extension-update-card-version flex items-center gap-4',
              isDialog
                ? 'mt-8 text-14 leading-[17px] text-r-neutral-foot'
                : 'mt-1 text-12 leading-[14px]'
            )}
          >
            <span>V {version}</span>
            {level > 1 && <img src={Dot} width={5} height={5} alt="" />}
          </div>
        </div>
        <div
          className={cn(
            'extension-update-card-notes',
            'w-full m-0 p-0 font-medium text-r-neutral-body whitespace-pre-wrap wrap-anywhere',
            isDialog ? 'text-14 leading-[17px]' : 'text-12 leading-[14px]'
          )}
        >
          {changelogContent.split('\n').map((line, i) => {
            if (line.startsWith('- ')) {
              return (
                <div
                  key={i}
                  className={cn(
                    'extension-update-card-note-li relative my-4 pl-16',
                    "before:content-['_'] before:block before:absolute before:left-6 before:top-[0.5em]",
                    'before:w-4 before:h-4 before:rounded-[50%] before:bg-r-neutral-foot'
                  )}
                >
                  {line.slice(2)}
                </div>
              );
            }
            if (line.startsWith('# ')) {
              return (
                // #192945 in both themes: the old rule read the misspelt
                // `---r-neutral-title-1`, so only its fallback ever applied.
                <div
                  key={i}
                  className="extension-update-card-note-title text-14 leading-[17px] font-semibold text-[#192945]"
                >
                  {line.slice(2)}
                </div>
              );
            }
            return (
              <div key={i} className="extension-update-card-note-line my-4">
                {line}
              </div>
            );
          })}
        </div>
        <Button
          type="primary"
          className={cn(
            'extension-update-card-button',
            'px-12 py-6 rounded-[4px] font-medium [box-shadow:none]',
            isDialog
              ? 'mt-4 w-full h-[44px] rounded-[8px] text-15 leading-[20px]'
              : 'w-[160px] h-32 text-14 leading-[18px]'
          )}
          loading={updating}
          onClick={handleUpdate}
        >
          {t('page.dashboard.settings.updateCard.update')}
        </Button>
      </div>
    </section>
  );
};
