import { t } from 'i18next';
import { getChainList } from './chain';
import { ConstructorOptions } from '@rabby-wallet/eth-walletconnect-keyring/type';

export const GET_WALLETCONNECT_CONFIG: () => ConstructorOptions = () => {
  return {
    // 1h
    maxDuration: 3600000,
    clientMeta: {
      description: t('global.appDescription'),
      url: 'https://rabby.io',
      icons: ['https://rabby.io/assets/images/favicon.png'],
      name: 'Rabby',
    },
    projectId: 'ed21a1293590bdc995404dff7e033f04',
  };
};

export const getAllChainIds = () =>
  getChainList('mainnet').map((item) => item.id);
