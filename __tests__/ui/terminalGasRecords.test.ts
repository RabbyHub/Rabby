import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Records } from '@/ui/terminal/pages/More/GasAccount/Records';
import { useGasAccountHistory } from '@/ui/views/GasAccount/hooks';

jest.mock('@/ui/views/GasAccount/hooks', () => ({
  useGasAccountHistory: jest.fn(),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
jest.mock('@/utils/chain', () => ({
  findChainByServerID: (id: string) =>
    id === 'base' ? { name: 'Base', scanLink: 'https://scan.test' } : undefined,
}));
jest.mock('@/utils', () => ({
  getTxScanLink: (url: string, hash: string) => url + '/tx/' + hash,
}));

function renderRecords(data: Record<string, unknown[]>) {
  (useGasAccountHistory as jest.Mock).mockReturnValue({
    txList: { rechargeList: [], withdrawList: [], list: [], ...data },
  });
  const container = document.createElement('div');
  container.innerHTML = renderToStaticMarkup(
    createElement(Records, { onRetry: jest.fn() })
  );
  return container;
}

test('an unavailable response cannot be presented as an empty history', () => {
  (useGasAccountHistory as jest.Mock).mockReturnValue({ loading: false });
  const html = renderToStaticMarkup(
    createElement(Records, { onRetry: jest.fn() })
  );
  expect(html).toContain('global.tryAgain');
  expect(html).not.toContain('noHistory');
  expect(renderRecords({}).textContent).toContain(
    'page.gasAccount.history.noHistory'
  );
});

test('a malformed entry does not display a fabricated date, amount or direction', () => {
  const view = renderRecords({ list: [{ history_type: 'withdraw' }] });
  expect(view.textContent).toBe('——');
});

test('completed records show only time, signed USD values and a known reward marker', () => {
  const entry = {
    chain_id: 'base',
    create_at: 1781202000,
    gas_cost_usd_value: 3,
  };
  const view = renderRecords({
    list: [
      { ...entry, id: '1', history_type: 'tx', usd_value: 0.1234 },
      { ...entry, id: '2', history_type: 'withdraw', usd_value: 0.00001 },
      {
        ...entry,
        id: '3',
        history_type: 'recharge',
        usd_value: 2,
        source: 'gas_account_airdrop',
      },
      { ...entry, id: '4', history_type: 'recharge', usd_value: 1 },
    ],
  });
  const rows = Array.from(view.querySelectorAll('time')).map(
    (time) => time.parentElement!
  );
  expect(rows.map((row) => row.lastElementChild?.textContent)).toEqual([
    '-$0.1234',
    '-<$0.0001',
    '+$2.0000',
    '+$1.0000',
  ]);
  expect(view.textContent).not.toContain('page.');
  expect(view.querySelectorAll('img')).toHaveLength(1);
  expect(rows[2].querySelector('img')).not.toBeNull();
});

test('an unknown history type has no inferred direction or description', () => {
  const view = renderRecords({
    list: [
      {
        id: '5',
        create_at: 1781202000,
        history_type: 'unknown',
        usd_value: 1.2345,
      },
    ],
  });
  const time = view.querySelector('time')!;
  expect(view.textContent).toBe(time.textContent + '$1.2345');
});

test('pending records use their list type and only link deposits with a known explorer', () => {
  const view = renderRecords({
    rechargeList: [
      { tx_id: 'bridge', from_chain_id: 'base', amount: 10 },
      { tx_id: 'other', chain_id: 'unknown', amount: 1 },
    ],
    withdrawList: [{ tx_id: 'withdraw', chain_id: 'base', amount: 3 }],
  });
  const links = view.querySelectorAll('a');
  expect(links).toHaveLength(1);
  expect(links[0].href).toBe('https://scan.test/tx/bridge');
  expect(links[0].textContent).toContain('page.gasAccount.deposit');
  expect(view.textContent).toContain('page.gasAccount.withdraw');
  expect(view.textContent?.match(/page\.terminal\.gas\.pending/g)).toHaveLength(
    3
  );
  expect(view.textContent).toContain('+$10.0000');
  expect(view.textContent).toContain('-$3.0000');
});

test('history reserves rows without showing an empty or retry state during the initial request', () => {
  (useGasAccountHistory as jest.Mock).mockReturnValue({ loading: true });
  const html = renderToStaticMarkup(
    createElement(Records, { onRetry: jest.fn() })
  );
  expect(html).toContain('aria-busy="true"');
  expect(html).not.toMatch(/global.Loading|global.tryAgain|noHistory/);
});
