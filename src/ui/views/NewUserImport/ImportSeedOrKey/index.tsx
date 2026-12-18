import { Card } from '@/ui/component/NewUserImport';
import PillsSwitch from '@/ui/component/PillsSwitch';
import clsx from 'clsx';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { ImportPrivateKey } from './ImportPrivateKey';
import { ImportSeedPhrase } from './ImportSeedPhrase';
import { useHideScreenshotContextMenu } from '@/ui/hooks/useScreenshotContextMenuVisible';

export const ImportSeedOrKey = () => {
  const navigate = useNavigate();

  const { t } = useTranslation();

  const options = React.useMemo(
    () =>
      [
        {
          key: 'seedPhrase',
          label: t('page.newUserImport.importSeedOrKey.seedPhrase'),
        },
        {
          key: 'privateKey',
          label: t('page.newUserImport.importSeedOrKey.privateKey'),
        },
      ] as const,
    [t]
  );
  const [selectedTab, setSelectedTab] = React.useState<
    typeof options[number]['key']
  >('seedPhrase');

  useHideScreenshotContextMenu();

  return (
    <Card
      onBack={() => {
        if (window.history.length) {
          navigate(-1);
        } else {
          navigate('/new-user/import-list', { replace: true });
        }
      }}
      className="flex flex-col min-h-[520px]"
      title={t('page.newUserImport.importSeedOrKey.title')}
    >
      <div className="mt-[16px]">
        <PillsSwitch
          value={selectedTab}
          onTabChange={(v) => {
            setSelectedTab(v);
          }}
          className="flex bg-r-neutral-line w-full my-[0] h-[36px] p-[2px] rounded-[8px]"
          itemClassname={clsx(
            'w-[50%] py-[7px] text-[15px] leading-[18px] font-medium rounded-[6px]'
          )}
          itemClassnameInActive={clsx('text-r-neutral-body')}
          itemClassnameActive="bg-r-neutral-bg-1"
          options={options}
        />
      </div>
      {selectedTab === 'seedPhrase' ? (
        <ImportSeedPhrase />
      ) : (
        <ImportPrivateKey />
      )}
    </Card>
  );
};
