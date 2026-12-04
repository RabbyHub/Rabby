import {
  Button,
  Drawer,
  DrawerProps,
  Form,
  Input,
  InputRef,
  Skeleton,
  Switch,
  Tooltip,
} from 'antd';
import React, { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import { useDocumentClass } from '@/ui/hooks/useDocumentClass';
import styles from './index.module.css';

import { useRabbyDispatch, useRabbySelector } from '@/ui/store';
import { isSameAddress, useAlias, useWallet } from '@/ui/utils';
import { padWatchAccount } from '@/ui/views/SelectToAddress/util';
import ThemeIcon from '../ThemeMode/ThemeIcon';
import { findAccountByPriority, pickKeyringThemeIcon } from '@/utils/account';
import {
  BRAND_ALIAN_TYPE_TEXT,
  KEYRING_CLASS,
  KEYRING_ICONS,
  WALLET_BRAND_CONTENT,
} from '@/constant';
import { useThemeMode } from '@/ui/hooks/usePreference';
import { useAddressRisks } from '@/ui/hooks/useAddressRisk';
import { useBrandIcon } from '@/ui/hooks/useBrandIcon';
import { RiskRow } from './RiskRow';
import { ellipsisAddress } from '@/ui/utils/address';
import { IExchange } from '../CexSelect';
import { Popup } from 'ui/component';

import { ReactComponent as RcWhitelistGuardBordered } from '@/ui/assets/component/whitelist-guard-bordered.svg';
import { ReactComponent as RcIconCloseCC } from 'ui/assets/component/close-cc.svg';
import { ReactComponent as IconEditPen } from 'ui/assets/edit-pen-cc.svg';
import { useForm } from 'antd/es/form/Form';
import { useShallow } from 'zustand/react/shallow';

interface AddressRiskAlertProps {
  visible: boolean;
  showClosableIcon?: boolean;
  title?: ReactNode;
  address: string;
  onCancel(): void;
  onConfirm?(cexId?: string): void;
  className?: string;
  height?: number | string;
  zIndex?: number;
  getContainer?: DrawerProps['getContainer'];
  editAlias?: string;
  editCex?: IExchange | null;
  type?: string;
  forWhitelist?: boolean;
}

export const AddressTypeCard = ({
  type,
  brandName,
  aliasName,
  cexInfo,
  inWhitelist,
  className = 'bg-r-neutral-card2 ',
  loading,
  allowEditAlias,
  address,
  getContainer,
}: {
  type: string;
  brandName: string;
  aliasName: string;
  address: string;
  className?: string;
  inWhitelist?: boolean;
  loading?: boolean;
  cexInfo: {
    id?: string;
    name?: string;
    logo?: string;
    isDeposit?: boolean;
  };
  allowEditAlias?: boolean;
  getContainer?: DrawerProps['getContainer'];
}) => {
  const { isDarkTheme } = useThemeMode();
  const { t } = useTranslation();
  const watchAddressTypeIcon = useBrandIcon({
    address,
    brandName,
    type,
  });

  const [form] = useForm();
  const [_alias, setAlias] = useAlias(address);
  const inputRef = useRef<InputRef>(null);
  useDocumentClass(styles.tooltipGlobalActive);
  const showCexInfo = useMemo(() => {
    return cexInfo.id && cexInfo.isDeposit && type === KEYRING_CLASS.WATCH;
  }, [cexInfo, type]);

  const showSideDesc = useMemo(() => {
    if (showCexInfo) {
      return true;
    }
    if (type === KEYRING_CLASS.GNOSIS) {
      return true;
    }
    return false;
  }, [type, showCexInfo]);

  const handleEditMemo = () => {
    form.setFieldsValue({
      memo: aliasName,
    });
    setTimeout(() => {
      inputRef.current?.focus();
    }, 200);
    const { destroy } = Popup.info({
      title: t('page.addressDetail.edit-memo-title'),
      isSupportDarkMode: true,
      size: 215,
      isNew: true,
      getContainer,
      content: (
        <div className="pt-[4px]">
          <Form
            form={form}
            onFinish={async () => {
              let values;
              try {
                values = await form.validateFields();
              } catch {
                // The form shows the error itself.
                return;
              }
              await setAlias(values.memo);
              destroy();
            }}
            initialValues={{
              memo: aliasName,
            }}
          >
            <Form.Item
              name="memo"
              className="h-[80px] mb-0"
              rules={[
                {
                  required: true,
                  message: t('page.addressDetail.please-input-address-note'),
                },
              ]}
            >
              <Input
                ref={inputRef}
                className="popup-input h-[48px] bg-r-neutral-card-1"
                size="large"
                placeholder={t('page.addressDetail.please-input-address-note')}
                autoFocus
                allowClear
                spellCheck={false}
                autoComplete="off"
                maxLength={50}
              ></Input>
            </Form.Item>
            <div className="text-center flex gap-x-16">
              <Button
                size="large"
                ghost
                onClick={() => destroy()}
                className={clsx(
                  'w-[200px]',
                  'text-r-blue-default',
                  'border-r-blue-default',
                  'hover:bg-r-blue-light-1 active:bg-r-neutral-black/10',
                  'before:content-none'
                )}
              >
                {t('global.Cancel')}
              </Button>
              <Button
                type="primary"
                size="large"
                className="w-[200px]"
                htmlType="submit"
              >
                {t('global.confirm')}
              </Button>
            </div>
          </Form>
        </div>
      ),
    });
  };

  return (
    <div className="flex gap-[8px] items-center justify-center">
      <div
        className={clsx(
          'rounded-[8px] px-[12px] h-[32px] flex items-center gap-[6px]',
          className
        )}
      >
        {loading ? (
          <>
            <Skeleton.Avatar
              className="bg-r-neutral-line w-[20px] h-[20px] rounded-full"
              size={20}
            />
            <Skeleton.Input
              classNames={{
                root: 'bg-r-neutral-line w-[94px] h-[16px] rounded-[2px]',
                content: 'bg-r-neutral-line w-[94px] h-[16px] rounded-[2px]',
              }}
            />
          </>
        ) : (
          <>
            <Tooltip
              classNames={{ root: 'alias-tooltip' }}
              title={inWhitelist ? t('page.whitelist.tips.tooltip') : ''}
            >
              <div className="relative w-[20px] h-[20px]">
                {showCexInfo ? (
                  <img
                    className="icon icon-account-type w-[20px] h-[20px] rounded-full"
                    src={cexInfo.logo}
                  />
                ) : (
                  <ThemeIcon
                    className="icon icon-account-type w-[20px] h-[20px]"
                    src={
                      type === KEYRING_CLASS.WATCH
                        ? watchAddressTypeIcon
                        : pickKeyringThemeIcon(brandName as any, isDarkTheme) ||
                          WALLET_BRAND_CONTENT[brandName]?.image ||
                          pickKeyringThemeIcon(type as any, isDarkTheme) ||
                          KEYRING_ICONS[type]
                    }
                  />
                )}
                {inWhitelist && (
                  <div className="absolute w-[18px] h-[18px] whitelist-guard-bordered-view text-r-blue-default">
                    <RcWhitelistGuardBordered width={18} height={18} />
                  </div>
                )}
              </div>
            </Tooltip>

            <Tooltip classNames={{ root: 'alias-tooltip' }} title={aliasName}>
              <div
                className={clsx(
                  'font-medium text-[13px] text-r-neutral-title1 truncate ',
                  showSideDesc ? 'max-w-[100px]' : 'max-w-[220px]'
                )}
              >
                {allowEditAlias ? _alias || aliasName : aliasName}
              </div>
            </Tooltip>
            {allowEditAlias && (
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  handleEditMemo();
                }}
                className={`
                        edit-pen
                        text-r-neutral-body transition-opacity duration-100 cursor-pointer
                        hover:text-r-blue-default
                      `}
              >
                <IconEditPen />
              </div>
            )}
          </>
        )}
      </div>
      {showSideDesc && (
        <div
          className={`
            text-r-blue-default rounded-[8px] bg-r-blue-light1 
              px-[12px] h-[32px] text-[13px] font-medium flex items-center
              whitespace-nowrap overflow-hidden text-ellipsis
          `}
        >
          {showCexInfo
            ? t('page.sendPoly.riskAlert.cexDepositAddress', {
                cexName: cexInfo.name,
              })
            : type === KEYRING_CLASS.GNOSIS
            ? t('page.sendPoly.riskAlert.cexAddress', {
                cexName: BRAND_ALIAN_TYPE_TEXT[type],
              })
            : BRAND_ALIAN_TYPE_TEXT[type]}
        </div>
      )}
    </div>
  );
};

export const AddressRiskAlert = ({
  title,
  visible,
  address,
  onConfirm,
  onCancel,
  className,
  height = 540,
  zIndex,
  showClosableIcon = true,
  getContainer,
  editAlias,
  forWhitelist,
  editCex,
  type,
}: AddressRiskAlertProps) => {
  const { t } = useTranslation();
  const dispatch = useRabbyDispatch();
  const wallet = useWallet();
  const { accountsList } = useRabbySelector(
    useShallow((s) => ({
      accountsList: s.accountToDisplay.accountsList,
    }))
  );

  const [form] = Form.useForm();
  const [hasInputPassword, setHasInputPassword] = useState(false);
  const [passwordError, setPasswordError] = useState(false);
  const [inWhiteList, setInWhiteList] = useState(false);

  const shouldPassword = useMemo(() => {
    // should password for whitelist
    return inWhiteList || forWhitelist;
  }, [inWhiteList, forWhitelist]);

  // disable detect risk when invisible
  const riskInfos = useAddressRisks({
    toAddress: visible ? address : '',
    editCex,
  });
  const addressSplit = useMemo(() => {
    if (!address) {
      return [];
    }
    const prefix = address.slice(0, 8);
    const middle = address.slice(8, -6);
    const suffix = address.slice(-6);

    return [prefix, middle, suffix];
  }, [address]);

  const targetAccount = useMemo(() => {
    const targetTypeAccounts = accountsList.filter(
      (acc) =>
        isSameAddress(acc.address, address) &&
        (type ? type.toLowerCase() === acc.type.toLowerCase() : true)
    );
    if (targetTypeAccounts.length > 0) {
      return findAccountByPriority(targetTypeAccounts);
    }
    const targetSameAddressAccounts = accountsList.filter((acc) =>
      isSameAddress(acc.address, address)
    );
    if (targetSameAddressAccounts.length > 0) {
      return findAccountByPriority(targetSameAddressAccounts);
    }
    return padWatchAccount(address);
  }, [accountsList, address, type]);

  const handleSubmit = async ({ password }: { password: string }) => {
    try {
      if (shouldPassword) {
        await wallet?.verifyPassword(password);
        await wallet.addWhitelist(password, address);
      } else {
        await wallet.removeWhitelist(address);
      }
      const confirmedCexId = forWhitelist
        ? editCex?.id
        : riskInfos?.addressDesc?.cex?.is_deposit
        ? riskInfos?.addressDesc?.cex?.id
        : undefined;
      onConfirm?.(confirmedCexId);
    } catch (e: any) {
      setPasswordError(true);
      form.setFields([
        {
          name: 'password',
          errors: [
            e?.message || t('component.AuthenticationModal.passwordError'),
          ],
        },
      ]);
    }
  };

  const disableSubmit = useMemo(() => {
    if (riskInfos.loading) {
      return true;
    }
    if (shouldPassword) {
      return !hasInputPassword || passwordError;
    }
    return false;
  }, [riskInfos.loading, shouldPassword, hasInputPassword, passwordError]);

  useEffect(() => {
    if (!visible) {
      form.resetFields();
      setPasswordError(false);
      setHasInputPassword(false);
      setInWhiteList(false);
    }
  }, [visible, form]);

  useEffect(() => {
    dispatch.accountToDisplay.getAllAccountsToDisplay();
  }, [dispatch.accountToDisplay]);

  const addressDescCex = forWhitelist ? undefined : riskInfos.addressDesc?.cex;

  return (
    <Drawer
      title={title || t('page.sendPoly.riskAlert.title')}
      size={height}
      closable={showClosableIcon}
      placement={'bottom'}
      open={visible}
      onClose={onCancel}
      rootClassName={clsx('custom-popup is-support-darkmode is-new', className)}
      zIndex={zIndex}
      destroyOnHidden
      closeIcon={
        <RcIconCloseCC className="w-[20px] h-[20px] text-r-neutral-foot" />
      }
      getContainer={getContainer}
      styles={{
        body: {
          paddingBottom: 0,
        },
      }}
    >
      <div className="flex flex-col h-full">
        <header
          className={clsx(
            'header bg-r-neutral-card1 rounded-[8px] px-[28px] py-[20px]',
            'flex flex-col items-center gap-[8px]',
            {
              'pb-0': riskInfos.hasNotRisk,
            }
          )}
        >
          {riskInfos.loadingAddrDesc ? (
            <Skeleton.Input
              classNames={{
                root: 'w-full h-[44px] rounded-[8px]',
                content: 'w-full h-[44px] rounded-[8px]',
              }}
              active
            />
          ) : (
            <div className="text-[16px] w-full text-center break-all">
              <span className="font-medium text-r-neutral-title1">
                {addressSplit[0]}
              </span>
              <span className="text-r-neutral-foot">{addressSplit[1]}</span>
              <span className="font-medium text-r-neutral-title1">
                {addressSplit[2]}
              </span>
            </div>
          )}
          {riskInfos.loadingAddrDesc ? (
            <Skeleton.Input
              classNames={{
                root: 'w-[100px] h-[32px] rounded-[8px] mt-[3px]',
                content: 'w-[100px] h-[32px] rounded-[8px] mt-[3px]',
              }}
              active
            />
          ) : (
            <AddressTypeCard
              type={targetAccount.type}
              address={address}
              cexInfo={{
                id: editCex?.id || addressDescCex?.id,
                name: editCex?.name || addressDescCex?.name,
                logo: editCex?.logo || addressDescCex?.logo_url,
                isDeposit: editCex?.id ? true : addressDescCex?.is_deposit,
              }}
              getContainer={getContainer}
              allowEditAlias={!forWhitelist}
              brandName={targetAccount.brandName}
              aliasName={
                editAlias ||
                targetAccount.alianName ||
                ellipsisAddress(targetAccount.address)
              }
            />
          )}
          {riskInfos.hasNotRisk && (
            <div className="w-full mt-[12px]">
              <div className="relative">
                <div className="absolute w-[calc(100%+32px)] left-[-16px] right-[-16px] h-[0.5px] bg-r-neutral-line" />
              </div>
              <div className="w-full h-[48px] flex flex-row justify-between items-center">
                <div className="text-r-neutral-body text-[13px]">
                  {t('page.sendPoly.riskAlert.TransferBefore')}
                </div>
                <div className="text-r-neutral-title1 font-medium text-[13px]">
                  {t('page.sendPoly.riskAlert.TransferBeforeValue')}
                </div>
              </div>
              {!forWhitelist && (
                <div className="w-full h-[48px] flex flex-row justify-between items-center">
                  <div className="text-r-neutral-body text-[13px]">
                    {t('page.sendPoly.riskAlert.AddToWhitelist')}
                  </div>
                  <div>
                    <Switch
                      checked={inWhiteList}
                      onChange={(v) => {
                        setInWhiteList(!!v);
                        if (!v) {
                          form.resetFields();
                          setHasInputPassword(false);
                          setPasswordError(false);
                        }
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </header>
        {riskInfos.loadingHasTransfer ? (
          <div className="flex-1">
            <div className="flex gap-[8px] mt-[30px] items-center bg-r-neutral-card1 rounded-[8px] py-[14px] px-[16px]">
              <Skeleton.Avatar
                size={16}
                className="w-[16px] h-[16px] rounded-full"
              />
              <Skeleton.Input
                classNames={{
                  root: 'w-[158px] rounded-[4px]',
                  content: 'w-[158px] rounded-[4px]',
                }}
                active
              />
            </div>
          </div>
        ) : (
          <div className="mt-[20px] flex-1">
            <main className="flex flex-col gap-[8px] mt-[8px]">
              {riskInfos.risks.map((item) => (
                <RiskRow key={item.type} desc={item.value} />
              ))}
            </main>
          </div>
        )}
        <div className="footer pb-[20px]">
          <div className="relative pb-[20px]">
            <div className="absolute left-[-20px] right-[-20px] h-[1px] bg-r-neutral-line" />
          </div>
          <div className="btn-wrapper w-[100%] flex justify-center">
            <Form className="w-full" onFinish={handleSubmit} form={form}>
              {shouldPassword && (
                <div
                  className={clsx(
                    styles.authFormItem,
                    passwordError && styles.hasError
                  )}
                >
                  <Form.Item
                    name="password"
                    rules={[
                      {
                        required: true,
                        message: t(
                          'component.AuthenticationModal.passwordRequired'
                        ),
                      },
                    ]}
                  >
                    <Input
                      className="popup-input"
                      placeholder={t(
                        'page.sendPoly.riskAlert.passwordPlaceholder'
                      )}
                      onChange={(e) => {
                        setHasInputPassword(e.target.value.length > 0);
                        setPasswordError(false);
                      }}
                      type="password"
                      size="large"
                      autoFocus
                      spellCheck={false}
                    />
                  </Form.Item>
                </div>
              )}

              <Button
                disabled={disableSubmit}
                type="primary"
                htmlType="submit"
                size="large"
                className="w-[100%] h-[48px] text-[16px]"
              >
                {t('global.confirm')}
              </Button>
            </Form>
          </div>
        </div>
      </div>
    </Drawer>
  );
};
