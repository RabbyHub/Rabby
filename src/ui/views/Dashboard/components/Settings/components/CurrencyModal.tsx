import React, { useEffect, useState } from 'react';
import { Input } from 'antd';
import { useTranslation } from 'react-i18next';
import IconCheck from 'ui/assets/check-2.svg';
import IconSearch from 'ui/assets/search.svg';
import { CurrencyItem } from '@/background/service/openapi';
import { useCurrencyOptions } from '@/ui/hooks/useCurrencyOptions';
import { useCurrency } from '@/ui/hooks/useCurrency';
import clsx from 'clsx';
import styles from './CurrencyModal.module.css';
import { SlidePanel, useSlideIn } from './SlidePanel';

export const CurrencyModal = ({ onClose }: { onClose(): void }) => {
  const { t } = useTranslation();
  const { show, hideThen } = useSlideIn();
  const [keyword, setKeyword] = useState('');
  const {
    currency,
    currencyList,
    setCurrentCurrency,
    syncCurrencyList,
  } = useCurrency();

  const filteredList = useCurrencyOptions(currencyList, currency.code, keyword);

  const handleSelect = async (item: CurrencyItem) => {
    hideThen(onClose);

    if (item.code !== currency.code) {
      setCurrentCurrency(item.code);
    }
  };

  useEffect(() => {
    syncCurrencyList();
  }, [syncCurrencyList]);

  return (
    <SlidePanel
      show={show}
      title={t('page.dashboard.settings.settings.currency')}
      onBack={() => hideThen(onClose)}
      className={clsx(styles.wrapper, 'pb-0')}
    >
      <Input
        prefix={<img src={IconSearch} />}
        className="currency-search"
        value={keyword}
        onChange={(e) => setKeyword(e.target.value)}
        placeholder={t('page.dashboard.settings.settings.searchCurrency')}
      />
      <div className={styles.list}>
        {filteredList.map((item) => {
          return (
            <div
              className={styles.item}
              key={item.code}
              onClick={() => {
                handleSelect(item);
              }}
            >
              <div className="currency-icon-wrapper">
                <img src={item.logo_url} alt="" className="currency-icon" />
              </div>
              {item.code} ({item.symbol})
              {currency.code === item.code && (
                <img src={IconCheck} alt="" className={styles.itemIcon} />
              )}
            </div>
          );
        })}
        {!filteredList.length && (
          <div className="currency-empty">{t('page.dashboard.noData')}</div>
        )}
      </div>
    </SlidePanel>
  );
};
