import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useHistory } from 'react-router-dom';
import { message, Switch } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { uniqBy } from 'lodash';
import AuthenticationModalPromise from 'ui/component/AuthenticationModal';
import { useWallet } from 'ui/utils';
import { KEYRING_TYPE } from '@/constant';
import { usePopupContainer } from '@/ui/hooks/usePopupContainer';
import { createQueryKey } from '@/ui/query/queryKey';
import { obj2query } from '@/ui/utils/url';
import { ReactComponent as IconArrowRight } from 'ui/assets/arrow-right-gray.svg';

// These hold no key of their own, so there is nothing to seal.
const NOT_COVERED: string[] = [
  KEYRING_TYPE.WatchAddressKeyring,
  KEYRING_TYPE.GnosisKeyring,
  KEYRING_TYPE.CoboArgusKeyring,
];

// How many sealed addresses the switch-on dialog names before "and N more".
const NAMED = 3;

const short = (address: string) =>
  `${address.slice(0, 6)}...${address.slice(-4)}`;

const LINK = 'cursor-pointer text-[13px] font-medium text-r-blue-default';

type Props = { address: string; type: string };

export const BunkerBar = ({ address, type }: Props) => {
  const { t } = useTranslation();
  const wallet = useWallet();
  const history = useHistory();
  const { getContainer } = usePopupContainer();
  const [progress, setProgress] = useState('');
  // Set while the owner is asked whether to check every address first.
  const [pending, setPending] = useState<string[]>();

  const { data: status, refetch: refresh } = useQuery({
    queryKey: createQueryKey('bunkerStatus', { address }),
    queryFn: () => wallet.getBunkerStatus(address),
  });

  // One tick for the consequence that hurts. The password is the real step.
  const confirm = (
    title: string,
    tick: string,
    description: string | undefined,
    action: (password: string) => Promise<void>
  ) =>
    AuthenticationModalPromise({
      title,
      description,
      checklist: [tick],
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
      await wallet.scanBunkerExposure(address);
    });

  // Say what the check sends before it starts.
  const askEnable = () =>
    run(async () => {
      const accounts = uniqBy(
        (await wallet.getAllClassAccounts())
          .filter((group) => !NOT_COVERED.includes(group.type))
          .flatMap((group) => group.accounts),
        (item) => item.address.toLowerCase()
      );
      setPending(accounts.map((item) => item.address));
    });

  // Find the addresses already in use first, so that they keep working.
  const handleEnable = (addresses: string[]) =>
    run(async () => {
      setPending(undefined);
      const sealed: string[] = [];
      let incomplete = 0;
      for (const [index, item] of addresses.entries()) {
        setProgress(
          t('page.bunker.checkingMany', {
            current: index + 1,
            total: addresses.length,
          })
        );
        const { reason } = await wallet.getBunkerStatus(item);
        if (reason && reason !== 'attempted') continue;
        const result = await wallet.scanBunkerExposure(item);
        if (result.exposed) continue;
        sealed.push(item);
        if (result.failed.length) incomplete += 1;
      }
      setProgress('');
      const names = sealed.slice(0, NAMED).map(short);
      if (sealed.length > NAMED) {
        names.push(
          t('page.bunker.enableMore', { count: sealed.length - NAMED })
        );
      }
      const lines = [
        t('page.bunker.enableResult', {
          sealed: sealed.length,
          list: names.length ? ` (${names.join(', ')})` : '',
          exposed: addresses.length - sealed.length,
        }),
        incomplete ? t('page.bunker.enableIncomplete', { incomplete }) : '',
        t('page.bunker.enableLimit'),
      ];
      await confirm(
        t('page.bunker.enableTitle'),
        t('page.bunker.enableRefuse'),
        lines.filter(Boolean).join(' '),
        (password) => wallet.setBunkerEnabled(password, true)
      );
    });

  const handleSwitch = (on: boolean) => {
    if (on) return askEnable();
    return confirm(
      t('page.bunker.disableTitle'),
      t('page.bunker.disableWarning'),
      undefined,
      (password) => wallet.setBunkerEnabled(password, false)
    );
  };

  const handleUnseal = () =>
    confirm(
      t('page.bunker.retireTitle', { tail: address.slice(-4) }),
      t('page.bunker.retirePermanent'),
      undefined,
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
            <div
              className={`mt-12 ${LINK}`}
              onClick={() =>
                confirm(
                  t('page.bunker.repairTitle'),
                  t('page.bunker.repairResult'),
                  t('page.bunker.repairLimit'),
                  (password) => wallet.resetBunkerRecord(password)
                )
              }
            >
              {t('page.bunker.repair')}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const isExposed = !!status.reason && status.reason !== 'attempted';

  // What Rabby knows about a sealed address, most telling first.
  const known = () => {
    if (status.messages) {
      return t('page.bunker.signedMessages', { count: status.messages });
    }
    if (status.reason) return t('page.bunker.reason.attempted');
    const { checked } = status;
    if (!checked) return t('page.bunker.notChecked');
    if (checked.failed || !checked.networks) {
      return t('page.bunker.incomplete', { count: checked.failed });
    }
    // A full history has dropped older messages: say so, not "none".
    return t(
      status.historyFull
        ? 'page.bunker.noneFoundHistoryFull'
        : 'page.bunker.noneFound',
      { count: checked.networks }
    );
  };

  return (
    <div className="rabby-list">
      <div className="rabby-list-item no-hover">
        <div className="rabby-list-item-content">
          <div className="rabby-list-item-label">
            {t('page.bunker.title')}
            <div className="text-[12px] font-normal text-r-neutral-foot">
              {t('page.bunker.scope')}
            </div>
          </div>
          <Switch
            checked={status.enabled}
            loading={!!progress}
            onChange={handleSwitch}
          />
        </div>
      </div>
      {pending ? (
        <div className="rabby-list-item no-hover">
          <div className="py-12 pr-16">
            <div className="text-[13px] text-r-neutral-body">
              {t('page.bunker.enableAsk', { count: pending.length })}
            </div>
            <div className="mt-12 flex gap-[20px]">
              <span className={LINK} onClick={() => handleEnable(pending)}>
                {t('page.bunker.enableStart')}
              </span>
              <span
                className="cursor-pointer text-[13px] text-r-neutral-foot"
                onClick={() => setPending(undefined)}
              >
                {t('global.Cancel')}
              </span>
            </div>
          </div>
        </div>
      ) : null}
      {!status.enabled && progress ? (
        <div className="rabby-list-item no-hover">
          <div className="py-12 pr-16 text-[13px] text-r-neutral-body">
            {progress}
          </div>
        </div>
      ) : null}
      {/* While the mode is off, an address has no bunker state worth a line. */}
      {status.enabled ? (
        <div className="rabby-list-item no-hover">
          <div className="py-12 pr-16">
            <span
              className={
                isExposed
                  ? 'rounded-[4px] bg-r-neutral-card-2 px-[10px] py-[4px] text-[13px] font-medium leading-[16px] text-r-neutral-body'
                  : 'rounded-[4px] bg-r-blue-light-1 px-[10px] py-[4px] text-[13px] font-medium leading-[16px] text-r-blue-default'
              }
            >
              {isExposed ? t('page.bunker.exposed') : t('page.bunker.sealed')}
            </span>
            <div className="mt-8 text-[13px] text-r-neutral-body">
              {isExposed
                ? t(`page.bunker.reason.${status.reason}`)
                : t('page.bunker.sealedBody')}
            </div>
            {isExposed ? null : (
              <>
                <div className="mt-4 text-[13px] text-r-neutral-foot">
                  {progress || known()}
                </div>
                <div className="mt-12 flex items-center gap-[8px]">
                  <span
                    className={progress ? `${LINK} opacity-50` : LINK}
                    onClick={progress ? undefined : handleCheck}
                  >
                    {t('page.bunker.check')}
                  </span>
                  <span className="text-[12px] text-r-neutral-foot">
                    {t('page.bunker.checkNote')}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}
      {status.enabled && !isExposed ? (
        <div className="rabby-list-item cursor-pointer" onClick={handleUnseal}>
          <div className="rabby-list-item-content">
            <div className="rabby-list-item-label">
              {t('page.bunker.retire')}
            </div>
            <div className="rabby-list-item-arrow">
              <IconArrowRight width={16} height={16} viewBox="0 0 12 12" />
            </div>
          </div>
        </div>
      ) : null}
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
