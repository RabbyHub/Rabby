import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  KEYRING_CLASS,
  WALLET_BRAND_CONTENT,
  WALLET_BRAND_TYPES,
} from 'consts';
import { BurnerImportFlow } from '@/ui/component/BurnerCard/BurnerImportFlow';
import { useRepeatImportConfirm } from '@/ui/utils/useRepeatImportConfirm';

export const BurnerConnect = () => {
  const { t } = useTranslation();
  const brand = WALLET_BRAND_CONTENT[WALLET_BRAND_TYPES.BURNER];
  const { show, contextHolder } = useRepeatImportConfirm();

  return (
    <div className="bg-r-neutral-bg1 h-full flex">
      <main className="bg-r-neutral-card1 rounded-[12px] m-auto w-[480px] p-40 flex flex-col items-center gap-20">
        <img className="w-[64px] h-[64px]" src={brand.image} />
        <h1 className="text-[24px] leading-[28px] font-medium text-r-neutral-title1">
          {t('page.newAddress.burner.title')}
        </h1>
        <BurnerImportFlow
          onDuplicate={(address) =>
            show({ address, type: KEYRING_CLASS.HARDWARE.BURNER })
          }
        />
      </main>
      {contextHolder}
    </div>
  );
};
