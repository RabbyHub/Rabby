import React, { useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { useNavigate } from 'react-router';
import { Button, Input, Switch, message } from 'antd';
import { useTranslation } from 'react-i18next';
import { isValidAddress } from '@ethereumjs/util';

import { FullscreenContainer } from '@/ui/component/FullscreenContainer';
import { getUiType, isSameAddress, useWallet } from '@/ui/utils';
import { PageHeader } from '@/ui/component';
import { AddressRiskAlert } from '@/ui/component/AddressRiskAlert';
import { CexListSelectModal, IExchange } from '@/ui/component/CexSelect';
import { AccountSelectorModal } from '@/ui/component/AccountSelector/AccountSelectorModal';
import {
  findSupportedExchange,
  resolveSupportedDepositExchange,
} from '@/ui/utils/cex';

// icons
import { ReactComponent as RcIconWarningCC } from '@/ui/assets/warning-cc.svg';
import { ReactComponent as RcIconDownCC } from '@/ui/assets/dashboard/arrow-down-cc.svg';
import IconSuccess from 'ui/assets/success.svg';
import { IconClearCC } from '@/ui/assets/component/IconClear';
import { ReactComponent as RcIconContactCC } from '@/ui/assets/contact-cc.svg';
import { useExchangeStore } from '@/ui/state/exchange';
import { getNormalizedAddressInputAfterPaste } from '@/ui/utils/addressInput';

import sendPageStyles from '@/ui/component/SendLike/sendPage.module.css';
import './styles.css';
import styles from './index.module.css';

const isTab = getUiType().isTab;
const isDesktop = getUiType().isDesktop;
const getContainer =
  isTab || isDesktop ? '.js-rabby-popup-container' : undefined;

const WhitelistInput = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const wallet = useWallet();
  const exchanges = useExchangeStore((state) => state.exchanges);
  // main state
  const [inputAddress, setInputAddress] = useState('');
  const [inputAlias, setInputAlias] = useState('');
  const [isCex, setIsCex] = useState(false);
  const [selectedExchange, setSelectedExchange] = useState<IExchange | null>(
    null
  );

  // other state
  const [isValidAddr, setIsValidAddr] = useState(true);
  const [showAddressRiskAlert, setShowAddressRiskAlert] = useState(false);
  const [showCexListModal, setShowCexListModal] = useState(false);
  const [showAddressSelector, setShowAddressSelector] = useState(false);
  const [isFocusAddress, setIsFocusAddress] = useState(false);
  const [isFocusAlias, setIsFocusAlias] = useState(false);
  const detectAddressRequestIdRef = useRef(0);
  const exchangesRef = useRef(exchanges);
  exchangesRef.current = exchanges;

  const resetState = useCallback(() => {
    detectAddressRequestIdRef.current += 1;
    setInputAddress('');
    setInputAlias('');
    setIsCex(false);
    setSelectedExchange(null);
    setIsValidAddr(true);
    wallet.setPageStateCache({
      path: '/whitelist-input',
      states: {},
    });
  }, [wallet]);
  const handleClickBack = useCallback(() => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/send-token', { replace: true });
    }
    wallet.clearPageStateCache();
  }, [navigate, wallet]);

  const detectAddress = useCallback(
    async (address: string) => {
      if (!isValidAddress(address)) {
        return;
      }
      const requestId = ++detectAddressRequestIdRef.current;
      const isLatestRequest = () =>
        requestId === detectAddressRequestIdRef.current;

      setIsCex(false);
      setSelectedExchange(null);

      try {
        const cexId = await wallet.getCexId(address);
        if (!isLatestRequest()) {
          return;
        }

        wallet.getAlianName(address).then((name) => {
          setInputAlias(name || '');
        });

        const localCexInfo = findSupportedExchange(exchangesRef.current, cexId);
        if (localCexInfo) {
          setIsCex(true);
          setSelectedExchange(localCexInfo);
          return;
        }

        const result = await wallet.openapi.addrDesc(address);
        if (!isLatestRequest()) {
          return;
        }

        const supportedExchange = resolveSupportedDepositExchange(
          result.desc.cex,
          exchangesRef.current
        );
        if (supportedExchange) {
          setIsCex(true);
          setSelectedExchange(supportedExchange);
        }
      } catch {
        // Treat lookup failures as a regular address.
      }
    },
    [wallet]
  );

  const handleInputChangeAddress = useCallback(
    (v) => {
      if (!isValidAddress(v)) {
        detectAddressRequestIdRef.current += 1;
        setInputAlias('');
        setIsValidAddr(!v);
        setIsCex(false);
        setSelectedExchange(null);
      } else {
        setIsValidAddr(true);
        detectAddress(v);
      }
      setInputAddress(v);
      wallet.setPageStateCache({
        path: '/whitelist-input',
        states: { inputAddress: v },
      });
    },
    [detectAddress, wallet]
  );

  const handlePasteAddress = useCallback(
    (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const normalizedValue = getNormalizedAddressInputAfterPaste({
        value: event.currentTarget.value,
        pastedText: event.clipboardData.getData('text'),
        selectionStart: event.currentTarget.selectionStart,
        selectionEnd: event.currentTarget.selectionEnd,
      });
      if (normalizedValue === null) {
        return;
      }
      event.preventDefault();
      handleInputChangeAddress(normalizedValue);
    },
    [handleInputChangeAddress]
  );

  const confirmToWhitelist = async (address: string) => {
    if (!isValidAddress(address)) {
      return;
    }
    const supportedExchange = findSupportedExchange(
      exchanges,
      selectedExchange?.id
    );
    await wallet.updateAlianName(
      address,
      inputAlias || '',
      isCex && supportedExchange ? supportedExchange.id : ''
    );
    setShowAddressRiskAlert(false);
    await wallet.clearPageStateCache();
    handleClickBack();
    message.success({
      icon: <img src={IconSuccess} className="icon icon-success" />,
      content: t('page.whitelist.tips.added'),
    });
  };

  const disabledSubmit = !isValidAddr || !inputAddress || !inputAlias;
  const supportedSelectedExchange = findSupportedExchange(
    exchanges,
    selectedExchange?.id
  );

  useEffect(() => {
    if (!selectedExchange) {
      return;
    }

    if (!supportedSelectedExchange) {
      detectAddressRequestIdRef.current += 1;
      setIsCex(false);
      setSelectedExchange(null);
      return;
    }

    if (supportedSelectedExchange !== selectedExchange) {
      setSelectedExchange(supportedSelectedExchange);
    }
  }, [selectedExchange, supportedSelectedExchange]);

  const handleSubmit = async () => {
    if (!isValidAddress(inputAddress)) {
      setIsValidAddr(false);
      return;
    }
    try {
      const whitelist = await wallet.getWhitelist();
      if (whitelist.some((a) => isSameAddress(a, inputAddress))) {
        message.error({
          content: t('page.whitelist.tips.repeated'),
        });
        return;
      }
      setShowAddressRiskAlert(true);
    } catch (e) {
      console.error('Failed to add whitelist:', e);
    }
  };

  const handleSelectAddress = (account: {
    address: string;
    alianName?: string;
    brandName?: string;
    type?: string;
  }) => {
    resetState();
    setInputAddress(account.address);
    wallet.setPageStateCache({
      path: '/whitelist-input',
      states: { inputAddress: account.address },
    });
    setInputAlias(account.alianName || '');
    setShowAddressSelector(false);
    detectAddress(account.address);
  };

  useEffect(() => {
    (async () => {
      try {
        const hasCache = await wallet.hasPageStateCache?.();
        if (hasCache) {
          const cache = await wallet.getPageStateCache?.();
          if (
            cache?.path === '/whitelist-input' &&
            cache?.states?.inputAddress &&
            window.history.length === 1
          ) {
            const cachedAddress = cache.states.inputAddress as string;
            handleInputChangeAddress(cachedAddress);
            return;
          }
        } else {
          wallet.setPageStateCache({
            path: '/whitelist-input',
            states: {},
          });
        }
      } catch (e) {
        /* empty */
      }
    })();
  }, [wallet, handleInputChangeAddress]);

  useEffect(() => {
    const handlePopState = () => {
      wallet.clearPageStateCache();
    };

    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [wallet]);

  return (
    <FullscreenContainer className={isDesktop ? 'h-[600px]' : 'h-[700px]'}>
      <div
        className={clsx(
          sendPageStyles.sendToken,
          isDesktop || isTab
            ? 'w-full h-full overflow-auto min-h-0 rounded-[12px] shadow-[0px_40px_80px_0px_rgba(43,57,143,0.40)'
            : ''
        )}
      >
        <PageHeader
          onBack={handleClickBack}
          // Same header as Send Token: this page also sits in .send-token.
          contentClassName="thin-header mb-0 font-black text-rb-neutral-title-1"
          forceShowBack
          canBack
        >
          {t('page.whitelist.title')}
        </PageHeader>
        <main className="flex-1 flex flex-col gap-[20px] mt-[20px]">
          <div className="flex flex-col gap-[8px]">
            <div className="flex justify-between items-center">
              <div className="text-[17px] font-medium text-r-neutral-title1">
                {t('page.whitelist.address')}
              </div>
              <div
                className="text-r-neutral-body cursor-pointer"
                onClick={() => setShowAddressSelector(true)}
              >
                <RcIconContactCC width={20} height={20} />
              </div>
            </div>
            <div className={clsx(styles.inputWrapper, 'relative')}>
              <Input.TextArea
                maxLength={44}
                placeholder={t('page.whitelist.enterAddress')}
                allowClear={false}
                autoFocus
                size="large"
                spellCheck={false}
                rows={4}
                onFocus={() => setIsFocusAddress(true)}
                onBlur={() => setIsFocusAddress(false)}
                value={inputAddress}
                onChange={(v) => handleInputChangeAddress(v.target.value)}
                onPaste={handlePasteAddress}
                className="rounded-[12px] leading-normal"
                classNames={{ textarea: styles.textarea }}
              />
              <div className="absolute w-[20px] h-[20px] right-[16px] bottom-[16px]">
                <IconClearCC
                  onClick={() => {
                    handleInputChangeAddress('');
                  }}
                  className={clsx(
                    isFocusAddress && inputAddress.length > 0
                      ? 'opacity-100 cursor-pointer'
                      : 'opacity-0 cursor-text'
                  )}
                />
              </div>
            </div>
            {!isValidAddr && (
              <div className="text-r-red-default text-[13px] font-medium flex gap-[4px] items-center">
                <div className="text-r-red-default">
                  <RcIconWarningCC />
                </div>
                <div>{t('page.whitelist.invalidAddress')}</div>
              </div>
            )}
          </div>
          <div className="flex flex-col gap-[8px]">
            <div className="text-[17px] font-medium text-r-neutral-title1">
              {t('page.whitelist.name')}
            </div>
            <div
              className={clsx(
                styles.aliasInputWrapper,
                'relative rounded-[12px] overflow-hidden'
              )}
            >
              <Input
                placeholder={t('page.whitelist.nameYourAddress')}
                allowClear={false}
                size="large"
                style={{ height: 52 }}
                value={inputAlias}
                onFocus={() => setIsFocusAlias(true)}
                onBlur={() => setIsFocusAlias(false)}
                onChange={(v) => setInputAlias(v.target.value)}
                className="border-bright-on-active bg-r-neutral-card1 rounded-[12px] leading-normal"
                classNames={{ input: styles.input }}
              />
              <div className="absolute w-[20px] h-[20px] right-[16px] bottom-[16px]">
                <IconClearCC
                  onClick={() => {
                    setInputAlias('');
                  }}
                  className={clsx(
                    isFocusAlias && inputAlias.length > 0
                      ? 'opacity-100 cursor-pointer'
                      : 'opacity-0 cursor-text'
                  )}
                />
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-[10px]">
            <div className="flex justify-between items-center">
              <div className="text-[17px] font-medium text-r-neutral-title1">
                {t('page.whitelist.exchangeAddress')}
              </div>
              <Switch
                checked={isCex}
                onChange={(v) => {
                  if (isValidAddress(inputAddress)) {
                    detectAddressRequestIdRef.current += 1;
                    setIsCex(!!v);
                    if (v && !supportedSelectedExchange) {
                      setShowCexListModal(true);
                    }
                  }
                }}
              />
            </div>
            {isCex && supportedSelectedExchange && (
              <div
                className={`
                  h-[52px]  bg-r-neutral-card1 rounded-[12px] w-full pl-[16px] pr-[18px] 
                  flex justify-between items-center cursor-pointer`}
                onClick={() => {
                  setShowCexListModal(true);
                }}
              >
                <div className="flex items-center gap-[8px]">
                  <img
                    src={supportedSelectedExchange.logo}
                    alt=""
                    className="w-[24px] h-[24px] rounded-full"
                  />
                  <div className="text-[15px] font-medium text-r-neutral-title1">
                    {supportedSelectedExchange.name}
                  </div>
                </div>
                <div className="text-r-neutral-foot">
                  <RcIconDownCC width={14} height={14} />
                </div>
              </div>
            )}
          </div>
        </main>
        <div className={'footer bg-r-neutral-bg2'}>
          <div className="btn-wrapper w-[100%] px-[16px] flex justify-center">
            <Button
              onClick={handleSubmit}
              disabled={disabledSubmit}
              type="primary"
              htmlType="submit"
              size="large"
              className="w-[100%] h-[48px] text-[16px]"
            >
              {t('global.confirm')}
            </Button>
          </div>
        </div>
      </div>
      <AddressRiskAlert
        address={inputAddress}
        visible={showAddressRiskAlert}
        getContainer={getContainer}
        editAlias={inputAlias}
        forWhitelist
        title={t('page.whitelist.riskTitle')}
        editCex={isCex ? supportedSelectedExchange : null}
        height="calc(100% - 60px)"
        onConfirm={() => {
          confirmToWhitelist(inputAddress);
        }}
        onCancel={() => {
          setShowAddressRiskAlert(false);
        }}
      />
      <CexListSelectModal
        visible={showCexListModal}
        onCancel={() => {
          setShowCexListModal(false);
          if (isCex && !supportedSelectedExchange) {
            setIsCex(false);
          }
        }}
        onSelect={(cex) => {
          detectAddressRequestIdRef.current += 1;
          setSelectedExchange(cex);
          setShowCexListModal(false);
        }}
        getContainer={getContainer}
        height="calc(100% - 60px)"
      />
      <AccountSelectorModal
        visible={showAddressSelector}
        value={null}
        onChange={handleSelectAddress}
        showWhitelistIcon
        onCancel={() => setShowAddressSelector(false)}
        getContainer={getContainer}
      />
    </FullscreenContainer>
  );
};

export default WhitelistInput;
