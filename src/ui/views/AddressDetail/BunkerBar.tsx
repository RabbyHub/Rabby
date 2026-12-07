import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useHistory } from 'react-router-dom';
import { Button, message, Switch } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { uniqBy } from 'lodash';
import { ReactComponent as IconArrowRight } from 'ui/assets/arrow-right-gray.svg';
import AuthenticationModalPromise from 'ui/component/AuthenticationModal';
import { useWallet } from 'ui/utils';
import { KEYRING_TYPE } from '@/constant';
import { usePopupContainer } from '@/ui/hooks/usePopupContainer';
import { createQueryKey } from '@/ui/query/queryKey';
import { obj2query } from '@/ui/utils/url';

// These hold no key of their own, so there is nothing to seal.
const NOT_COVERED: string[] = [
  KEYRING_TYPE.WatchAddressKeyring,
  KEYRING_TYPE.GnosisKeyring,
  KEYRING_TYPE.CoboArgusKeyring,
];

type Props = { address: string; type: string };

export const BunkerBar = ({ address, type }: Props) => {
  const { t } = useTranslation();
  const wallet = useWallet();
  const history = useHistory();
  const { getContainer } = usePopupContainer();
  const [progress, setProgress] = useState('');
  const [scan, setScan] = useState<{ checked: number; failed: string[] }>();

  const { data: status, refetch: refresh } = useQuery({
    queryKey: createQueryKey('bunkerStatus', { address }),
    queryFn: () => wallet.getBunkerStatus(address),
  });

  const confirm = (
    title: string,
    checklist: string[],
    action: (password: string) => Promise<void>
  ) =>
    AuthenticationModalPromise({
      title,
      checklist,
      confirmText: t('global.confirm'),
      cancelText: t('global.Cancel'),
      validationHandler: action,
      onFinished: refresh,
      onCancel: () => undefined,
      wallet,
      getContainer,
    });

  const run = async (job: () => Promise<void>) => {
    try {
      await job();
    } catch (e) {
      message.error((e as Error)?.message || t('page.bunker.checkFailed'));
    } finally {
      setProgress('');
      refresh();
    }
  };

  const handleCheck = () =>
    run(async () => {
      setProgress(t('page.bunker.checking'));
      setScan(await wallet.scanBunkerExposure(address));
    });

  // Find the addresses already in use first, so that they keep working.
  const handleEnable = () =>
    run(async () => {
      const accounts = uniqBy(
        (await wallet.getAllClassAccounts())
          .filter((group) => !NOT_COVERED.includes(group.type))
          .flatMap((group) => group.accounts),
        (item) => item.address.toLowerCase()
      );
      let exposed = 0;
      let incomplete = 0;
      for (const [index, item] of accounts.entries()) {
        setProgress(
          t('page.bunker.checkingMany', {
            current: index + 1,
            total: accounts.length,
          })
        );
        const { reason } = await wallet.getBunkerStatus(item.address);
        if (reason && reason !== 'attempted') {
          exposed += 1;
          continue;
        }
        const result = await wallet.scanBunkerExposure(item.address);
        if (result.exposed) exposed += 1;
        else if (result.failed.length) incomplete += 1;
      }
      setProgress('');
      await confirm(
        t('page.bunker.enableTitle'),
        [
          t(
            incomplete
              ? 'page.bunker.enableResultIncomplete'
              : 'page.bunker.enableResult',
            { exposed, sealed: accounts.length - exposed, incomplete }
          ),
          t('page.bunker.enableRefuse'),
          t('page.bunker.enableLimit'),
        ],
        (password) => wallet.setBunkerEnabled(password, true)
      );
    });

  const handleSwitch = (on: boolean) => {
    if (on) return handleEnable();
    return confirm(
      t('page.bunker.disableTitle'),
      [t('page.bunker.disableWarning')],
      (password) => wallet.setBunkerEnabled(password, false)
    );
  };

  const handleRetire = () =>
    confirm(
      t('page.bunker.retireTitle', { tail: address.slice(-4) }),
      [t('page.bunker.retireExposed'), t('page.bunker.retirePermanent')],
      (password) => wallet.retireBunkerAddress(password, address)
    );

  if (!status || NOT_COVERED.includes(type)) return null;

  // The stored record could not be read, so the background signs nothing.
  // Say so, and offer the one way out.
  if (status.damaged) {
    return (
      <div className="rabby-list">
        <div className="rabby-list-item no-hover">
          <div className="py-12 pr-16">
            <div className="text-[14px] font-medium text-r-neutral-title-1">
              {t('page.bunker.title')}
            </div>
            <div className="mt-4 text-[13px] text-r-neutral-body">
              {t('page.bunker.damaged')}
            </div>
            <div className="mt-12">
              <Button
                size="small"
                onClick={() =>
                  confirm(
                    t('page.bunker.repairTitle'),
                    [
                      t('page.bunker.repairResult'),
                      t('page.bunker.repairLimit'),
                    ],
                    (password) => wallet.resetBunkerRecord(password)
                  )
                }
              >
                {t('page.bunker.repair')}
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const isExposed = !!status.reason && status.reason !== 'attempted';

  const describe = () => {
    if (progress) return progress;
    if (isExposed) return t(`page.bunker.reason.${status.reason}`);
    // Known without asking any network: Rabby's own history of messages.
    if (status.messages) {
      return t('page.bunker.signedMessages', { count: status.messages });
    }
    if (!scan) {
      return status.reason
        ? t('page.bunker.reason.attempted')
        : t('page.bunker.notChecked');
    }
    if (scan.failed.length || !scan.checked) {
      return t('page.bunker.incomplete', {
        count: scan.failed.length,
        names: scan.failed.slice(0, 3).join(', '),
      });
    }
    // A full history has dropped older messages: say so, not "none".
    return t(
      status.historyFull
        ? 'page.bunker.noneFoundHistoryFull'
        : 'page.bunker.noneFound',
      { count: scan.checked }
    );
  };

  return (
    <div className="rabby-list">
      <div className="rabby-list-item no-hover">
        <div className="rabby-list-item-content">
          <div className="rabby-list-item-label">{t('page.bunker.title')}</div>
          <Switch
            checked={status.enabled}
            loading={!!progress}
            onChange={handleSwitch}
          />
        </div>
      </div>
      <div className="rabby-list-item no-hover">
        <div className="py-12 pr-16">
          <div className="text-[14px] font-medium text-r-neutral-title-1">
            {isExposed
              ? t('page.bunker.exposed')
              : status.enabled
              ? t('page.bunker.sealed')
              : status.reason || status.messages
              ? t('page.bunker.maybeExposed')
              : t('page.bunker.noExposure')}
          </div>
          <div className="mt-4 text-[13px] text-r-neutral-body">
            {describe()}
          </div>
          {isExposed ? null : (
            <div className="mt-12 flex gap-[8px]">
              <Button size="small" disabled={!!progress} onClick={handleCheck}>
                {t('page.bunker.check')}
              </Button>
              {status.enabled ? (
                <Button
                  size="small"
                  disabled={!!progress}
                  onClick={handleRetire}
                >
                  {t('page.bunker.retire')}
                </Button>
              ) : null}
            </div>
          )}
        </div>
      </div>
      {/* The mover needs the seal, and for now a seed phrase address. */}
      {isExposed && status.enabled && type === KEYRING_TYPE.HdKeyring ? (
        <div
          className="rabby-list-item cursor-pointer"
          onClick={() =>
            history.push({
              pathname: '/settings/move-funds',
              search: `?${obj2query({ address })}`,
            })
          }
        >
          <div className="rabby-list-item-content">
            <div className="rabby-list-item-label">
              {t('page.bunker.move.entry')}
            </div>
            <div className="rabby-list-item-arrow">
              <IconArrowRight width={16} height={16} viewBox="0 0 12 12" />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
