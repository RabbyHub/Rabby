import React from 'react';
import { useMount } from 'ahooks';
import { useTranslation } from 'react-i18next';
import { useHistory } from 'react-router-dom';
import { WALLET_BRAND_CONTENT, WALLET_BRAND_TYPES } from '@/constant';
import { BurnerImportFlow } from '@/ui/component/BurnerCard/BurnerImportFlow';
import { Card } from '@/ui/component/NewUserImport';
import { useNewUserGuideStore } from './hooks/useNewUserGuideStore';

export const NewUserImportBurner = () => {
  const { t } = useTranslation();
  const history = useHistory();
  const { store } = useNewUserGuideStore();
  const brand = WALLET_BRAND_CONTENT[WALLET_BRAND_TYPES.BURNER];

  // onboarding keeps the password in memory only; a reload loses it
  useMount(() => {
    if (!store.password) {
      history.replace('/new-user/guide');
    }
  });

  return (
    <Card
      onBack={() => {
        history.goBack();
      }}
      className="flex flex-col"
    >
      <div className="flex-1 mt-[18px] overflow-auto">
        <header className="mb-[20px]">
          <img
            src={brand.image}
            className="w-[52px] h-[52px] mb-[16px] block mx-auto"
          />
          <h1 className="text-r-neutral-title1 text-center text-[24px] font-semibold leading-[29px]">
            {t('page.newAddress.burner.title')}
          </h1>
        </header>
        <BurnerImportFlow isNewUser />
      </div>
    </Card>
  );
};
