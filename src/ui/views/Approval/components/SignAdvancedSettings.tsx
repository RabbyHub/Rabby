import { Card } from './Card';
import { Button, Form, Input, InputRef, Tooltip } from 'antd';
import { ValidateStatus } from 'antd/es/form/FormItem';
import BigNumber from 'bignumber.js';
import clsx from 'clsx';
import { MINIMUM_GAS_LIMIT } from 'consts';
import React, { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Popup } from 'ui/component';
import styles from './SignAdvancedSettings.module.css';

export interface GasSelectorResponse {
  gasLimit: number;
  gasLimitEdited?: boolean;
  nonce: number;
}

interface GasSelectorProps {
  minimumGasLimit?: number;
  gasLimit: string | undefined;
  onChange(gas: GasSelectorResponse): void;
  isReady: boolean;
  recommendGasLimit: number | string | BigNumber;
  recommendNonce: number | string | BigNumber;
  nonce: string;
  disableNonce: boolean;
  disabled?: boolean;
  manuallyChangeGasLimit: boolean;
}

export const SignAdvancedSettings = ({
  minimumGasLimit = MINIMUM_GAS_LIMIT,
  gasLimit,
  onChange,
  isReady,
  recommendGasLimit,
  recommendNonce,
  nonce,
  disableNonce,
  disabled,
  manuallyChangeGasLimit,
}: GasSelectorProps) => {
  const gasLimitInputRef = React.useRef<InputRef>(null);
  const [visible, setVisible] = React.useState(false);
  const { t } = useTranslation();
  const [gasLimitDraft, setGasLimitDraft] = useState<string>();
  const [nonceDraft, setNonceDraft] = useState<number>();
  const afterGasLimit = gasLimitDraft ?? Number(gasLimit);
  const validGasLimit =
    Number.isSafeInteger(Number(afterGasLimit)) &&
    Number(afterGasLimit) >= minimumGasLimit;
  const customNonce = nonceDraft ?? Number(nonce);
  const [isFirstTimeLoad, setIsFirstTimeLoad] = useState(true);
  const [validateStatus, setValidateStatus] = useState<
    Record<string, { status: ValidateStatus; message: string | null }>
  >({
    gasLimit: {
      status: 'success',
      message: null,
    },
    nonce: {
      status: 'success',
      message: null,
    },
  });

  const handleSetRecommendTimes = () => {
    if (disabled) return;
    const value = new BigNumber(recommendGasLimit).times(1.5).toFixed(0);
    setGasLimitDraft(value);
  };

  const formValidator = () => {
    const newValue: Record<string, { status: any; message: string | null }> = {
      ...validateStatus,
      gasLimit: {
        status: 'success',
        message: null,
      },
      nonce: {
        status: 'success',
        message: null,
      },
    };

    if (!afterGasLimit) {
      newValue.gasLimit = {
        status: 'error',
        message: t('page.signTx.gasLimitEmptyAlert'),
      };
    } else if (!validGasLimit) {
      newValue.gasLimit = {
        status: 'error',
        message: t('page.signTx.gasLimitMinValueAlert', {
          min: minimumGasLimit,
        }),
      };
    }
    if (new BigNumber(customNonce).lt(recommendNonce) && !disableNonce) {
      newValue.nonce = {
        status: 'error',
        message: t('page.signTx.nonceLowerThanExpect', [
          new BigNumber(recommendNonce).toString(),
        ]),
      };
    }

    setValidateStatus(newValue);
  };

  const handleConfirmGas = () => {
    onChange({
      gasLimit: Number(afterGasLimit),
      ...(gasLimitDraft !== undefined && { gasLimitEdited: true }),
      nonce: Number(customNonce),
    });
  };

  const handleGasLimitChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (/^\d*$/.test(e.target.value)) {
      setGasLimitDraft(e.target.value);
    }
  };

  const handleCustomNonceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (/^\d*$/.test(e.target.value)) {
      setNonceDraft(Number(e.target.value));
    }
  };

  const closeSettings = () => {
    setVisible(false);
    setGasLimitDraft(undefined);
    setNonceDraft(undefined);
  };

  const handleModalConfirmGas = () => {
    if (!validGasLimit) return;
    handleConfirmGas();
    closeSettings();
  };

  useEffect(() => {
    formValidator();
  }, [
    minimumGasLimit,
    validGasLimit,
    afterGasLimit,
    customNonce,
    recommendNonce,
    disableNonce,
  ]);

  useEffect(() => {
    if (isReady && isFirstTimeLoad) {
      setIsFirstTimeLoad(false);
    }
  }, [isReady]);

  useEffect(() => {
    if (visible) {
      setTimeout(() => {
        gasLimitInputRef.current?.focus();
      }, 50);
    }
  }, [visible]);

  return (
    <>
      <Card
        headline={t('page.signTx.advancedSettings')}
        onClick={() => setVisible(true)}
        hasDivider={manuallyChangeGasLimit}
      >
        {manuallyChangeGasLimit && (
          <ul className="p-16 ml-16 mb-0 list-disc">
            <li className="font-normal text-13 leading-[15px] text-r-neutral-body">
              {t('page.signTx.manuallySetGasLimitAlert')} {Number(gasLimit)}
            </li>
          </ul>
        )}
      </Card>
      <Popup
        isNew
        size={392}
        open={visible}
        placement="bottom"
        mask={{ closable: true }}
        closable
        isSupportDarkMode
        onClose={closeSettings}
        className="gas-modal"
        title={t('page.signTx.advancedSettings')}
      >
        <div className={styles.div}>
          <Form onFinish={handleConfirmGas}>
            <div className="gas-limit">
              <p
                className={clsx('gas-limit-label flex leading-[16px]', {
                  disabled: disabled,
                })}
              >
                <span className="flex-1">{t('page.signTx.gasLimitTitle')}</span>
              </p>
              <div className="expanded gas-limit-panel-wrapper widget-has-ant-input">
                <Tooltip
                  title={
                    disabled
                      ? t('page.signTx.gasNotRequireForSafeTransaction')
                      : null
                  }
                >
                  <div>
                    <Form.Item
                      className={clsx('gas-limit-panel mb-0', {
                        disabled: disabled,
                      })}
                      validateStatus={validateStatus.gasLimit.status}
                    >
                      <Input
                        ref={gasLimitInputRef}
                        className="popup-input"
                        value={afterGasLimit}
                        onChange={handleGasLimitChange}
                        disabled={disabled}
                      />
                    </Form.Item>
                  </div>
                </Tooltip>
                {validateStatus.gasLimit.message ? (
                  <p className="tip text-r-red-default not-italic">
                    {validateStatus.gasLimit.message}
                  </p>
                ) : (
                  <p className={clsx('tip', { disabled: disabled })}>
                    <Trans
                      i18nKey="page.signTx.recommendGasLimitTip"
                      values={{
                        est: Number(recommendGasLimit),
                        current: new BigNumber(afterGasLimit)
                          .div(recommendGasLimit)
                          .toFixed(1),
                      }}
                    />
                    <span
                      className="recommend-times"
                      onClick={handleSetRecommendTimes}
                    >
                      1.5x
                    </span>
                    .
                  </p>
                )}
                <div className={clsx({ 'opacity-50': disableNonce })}>
                  <p className="gas-limit-title mt-20 mb-0 leading-[16px]">
                    {t('page.signTx.nonceTitle')}
                  </p>
                  <Form.Item
                    className="gas-limit-panel mb-0"
                    required
                    validateStatus={validateStatus.nonce.status}
                  >
                    <Input
                      className="popup-input"
                      value={customNonce}
                      onChange={handleCustomNonceChange}
                      disabled={disableNonce}
                    />
                  </Form.Item>
                  {validateStatus.nonce.message ? (
                    <p className="tip text-r-red-default not-italic">
                      {validateStatus.nonce.message}
                    </p>
                  ) : (
                    <p className="tip">
                      {t('page.signTx.gasLimitModifyOnlyNecessaryAlert')}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </Form>
        </div>
        <div className="flex justify-center mt-32 popup-footer">
          <Button
            type="primary"
            className="w-full mx-20"
            size="large"
            onClick={handleModalConfirmGas}
            disabled={!isReady || !validGasLimit}
          >
            {t('global.confirm')}
          </Button>
        </div>
      </Popup>
    </>
  );
};
