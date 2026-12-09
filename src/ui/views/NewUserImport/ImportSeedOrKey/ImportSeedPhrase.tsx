import React, { useEffect } from 'react';
import { Card } from '@/ui/component/NewUserImport';
import { Link, useHistory } from 'react-router-dom';
import { Button, Form, Input } from 'antd';
import WordsMatrix from '@/ui/component/WordsMatrix';
import clsx from 'clsx';
import { useRabbyDispatch } from '@/ui/store';
import { getUiType, useWallet } from '@/ui/utils';
import { useTranslation } from 'react-i18next';
import { useNewUserGuideStore } from '@/ui/state/newUserGuide';
import * as bip39 from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english';
import { useRequest } from 'ahooks';
import styles from './ImportSeedPhrase.module.css';

type IFormStates = {
  mnemonics: string;
  passphrase: string;
};

const ImportSeedPhraseContent = () => {
  const history = useHistory();
  const store = useNewUserGuideStore((state) => state.data);

  const wallet = useWallet();
  const [form] = Form.useForm<IFormStates>();
  const { t } = useTranslation();
  const dispatch = useRabbyDispatch();
  const [needPassphrase, setNeedPassphrase] = React.useState(false);
  const [slip39ErrorIndex, setSlip39ErrorIndex] = React.useState<number>(-1);
  const [isSlip39, setIsSlip39] = React.useState(false);
  const [slip39GroupNumber, setSlip39GroupNumber] = React.useState(1);
  const [formValues, setFormValues] = React.useState<IFormStates>({
    mnemonics: '',
    passphrase: '',
  });

  const onPassphrase = React.useCallback((val: boolean) => {
    setNeedPassphrase(val);
  }, []);

  const checkSubmitSlip39Mnemonics = React.useCallback(
    async (mnemonics: string) => {
      if (!isSlip39) return;
      const secretShares = mnemonics.split('\n').filter((v) => v);

      for (let i = 0; i < secretShares.length; i++) {
        try {
          await wallet.slip39DecodeMnemonic(secretShares[i]);
        } catch (err) {
          setSlip39ErrorIndex(i);
          throw new Error(err.message);
        }
      }
    },
    [isSlip39, wallet]
  );

  useEffect(() => {
    (async () => {
      if (await wallet.hasPageStateCache()) {
        const cache = await wallet.getPageStateCache();
        if (cache && cache.path === history.location.pathname) {
          form.setFieldsValue({
            ...cache.states,
            mnemonics: '',
            passphrase: '',
          });
        }
      }
    })();

    return () => {
      wallet.clearPageStateCache();
    };
  }, []);

  useEffect(() => {
    if (!needPassphrase) {
      form.setFieldsValue({
        passphrase: '',
      });
    }
  }, [needPassphrase, form]);

  const [secretShares, setSecretShares] = React.useState<string[]>([]);
  const checkSlip39Mnemonics = React.useCallback(
    async (mnemonics: string) => {
      if (!isSlip39) return;
      const _secretShares = mnemonics.split('\n').filter((v) => v);

      setSecretShares(_secretShares);
      try {
        const groupThreshold = await wallet.slip39GetThreshold(_secretShares);
        setSlip39GroupNumber(groupThreshold);
        form.setFieldsValue({
          mnemonics: _secretShares.slice(0, groupThreshold).join('\n'),
        });
      } catch (err) {
        console.log('slip39GetThreshold error', err);
      }
    },
    [isSlip39, form, wallet]
  );

  const [errMsgs, setErrMsgs] = React.useState<string[]>();

  const disabledButton = React.useMemo(() => {
    if (!isSlip39) return;
    return secretShares.length < slip39GroupNumber;
  }, [isSlip39, secretShares, slip39GroupNumber]);

  const validateMnemonic = React.useCallback(
    async (mnemonics: string, skipSlip39?: boolean) => {
      try {
        if (skipSlip39 && isSlip39) return true;
        if (!isSlip39) {
          return bip39.validateMnemonic(mnemonics, wordlist);
        }
        const result = await wallet.validateMnemonic(mnemonics);
        return result;
      } catch (err) {
        return false;
      }
    },
    [isSlip39, wallet]
  );

  const run = React.useCallback(
    async ({
      mnemonics,
      passphrase,
    }: {
      mnemonics: string;
      passphrase: string;
    }) => {
      const {
        seedPhraseGeneration,
        setSeedPhrase,
      } = useNewUserGuideStore.getState();
      try {
        await checkSubmitSlip39Mnemonics(mnemonics);

        if (!(await validateMnemonic(mnemonics))) {
          throw new Error(
            t('page.newAddress.theSeedPhraseIsInvalidPleaseCheck')
          );
        }

        if (!setSeedPhrase(mnemonics, passphrase, seedPhraseGeneration)) return;
        history.push('/new-user/import/seed-phrase/set-password');
      } catch (err) {
        form.setFields([
          {
            name: 'mnemonics',
            value: form.getFieldValue('mnemonics'),
          },
        ]);
        setErrMsgs([
          err?.message ||
            t('page.newAddress.theSeedPhraseIsInvalidPleaseCheck'),
        ]);
      }
    },
    [validateMnemonic, checkSubmitSlip39Mnemonics, form, t, history]
  );

  return (
    <div className="flex flex-col flex-1 pt-[12px]">
      <Form
        form={form}
        className={clsx('flex flex-col flex-1')}
        onFinish={run}
        onValuesChange={async (states, values) => {
          setFormValues(values as IFormStates);
          setErrMsgs([]);
          setSlip39ErrorIndex(-1);
        }}
      >
        <div className={clsx(styles.formItemWrapper, 'relative')}>
          <Form.Item
            name="mnemonics"
            className={clsx(
              isSlip39 ? 'mb-16' : 'mb-[24px]',
              errMsgs?.length && 'mnemonics-with-error'
            )}
          >
            <WordsMatrix.MnemonicsInputs
              newUserImport
              slip39GroupNumber={slip39GroupNumber}
              isSlip39={isSlip39}
              onSlip39Change={setIsSlip39}
              onPassphrase={onPassphrase}
              errMsgs={errMsgs}
              onChange={checkSlip39Mnemonics}
              setSlip39GroupNumber={setSlip39GroupNumber}
              errorIndexes={[slip39ErrorIndex]}
            />
          </Form.Item>
          {needPassphrase && (
            <Form.Item name="passphrase" className={clsx('mb-[12px]')}>
              <Input
                type="password"
                className={clsx(
                  isSlip39 ? 'h-[56px] text-15' : 'h-[44px]',
                  'border-rabby-neutral-line bg-rabby-neutral-card-1 focus:border-r-blue-default text-r-neutral-title-1'
                )}
                spellCheck={false}
                placeholder={t('page.newAddress.seedPhrase.passphrase')}
              />
            </Form.Item>
          )}
        </div>

        <footer className="mt-auto">
          {!formValues.mnemonics?.trim() ? (
            <div className="text-[13px] leading-[16px] text-r-neutral-foot mb-[16px] text-center">
              {t('page.newUserImport.importSeedPhrase.noWallet')}{' '}
              <Link
                to="/new-user/create-seed-phrase"
                className="text-r-blue-default"
              >
                {t('page.newUserImport.importSeedPhrase.createWallet')}
              </Link>
            </div>
          ) : null}
          <Button
            htmlType="submit"
            disabled={disabledButton}
            block
            type="primary"
            className={clsx(
              'h-[52px] shadow-none rounded-[8px]',
              'text-[15px] leading-[18px] font-medium'
            )}
          >
            {t('global.next')}
          </Button>
        </footer>
      </Form>
    </div>
  );
};

// The popup check lives here so it does not sit in front of the content
// component's hooks (rules of hooks). In the popup, redirect to the dashboard.
export const ImportSeedPhrase = () => {
  const history = useHistory();
  const isPop = getUiType().isPop;

  useEffect(() => {
    if (isPop) {
      history.replace('/dashboard');
    }
  }, [isPop, history]);

  return isPop ? null : <ImportSeedPhraseContent />;
};
