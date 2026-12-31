/* eslint-disable @typescript-eslint/no-var-requires -- jest.mock factories load the shared harness */
import { act } from 'react';

import { useAccountStore } from '@/ui/state/account';

import { DEPOSIT, openDetail, openSheetFrom } from './harness/flows';
import { loadPages, openSheet, settle, setupPageTest } from './harness/render';
import { POOL_ID, setupUniv2 } from './harness/scenarios';

jest.mock('react-i18next', () =>
  require('./harness/env').mockModules.i18next()
);
jest.mock('@/i18n', () => require('./harness/env').mockModules.rabbyI18n());
jest.mock('@/ui/wallet', () => require('./harness/env').mockModules.wallet());
jest.mock('@/ui/hooks/useSigner', () =>
  require('./harness/env').mockModules.signer()
);

const { Detail } = loadPages();

describe('Staking sheets: account switch', () => {
  setupPageTest();

  test('switching account closes an open sheet, and switching back keeps it closed', async () => {
    setupUniv2({ lpBalance: 0n });
    await openDetail(Detail, POOL_ID.UNIV2);
    await openSheetFrom(DEPOSIT);
    const first = useAccountStore.getState().currentAccount;

    await act(async () => {
      useAccountStore.setState({
        currentAccount: {
          ...first,
          address: '0x2222222222222222222222222222222222222222',
        } as any,
      });
    });
    await settle(200);
    expect(openSheet()).toBeFalsy();

    await act(async () => {
      useAccountStore.setState({ currentAccount: first });
    });
    await settle(200);
    expect(openSheet()).toBeFalsy();
  });
});
