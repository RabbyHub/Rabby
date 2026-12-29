import { fireEvent, render } from '@testing-library/react';
import { ethers } from 'ethers';
import { createElement } from 'react';
import { formatAmount } from '@/ui/utils/number';
import * as transaction from '@/ui/utils/transaction';
import TokenApprove from '@/ui/views/Approval/components/Actions/TokenApprove';

// swc defines a module's exports as read-only getters, which jest.spyOn cannot
// replace, so the mock wraps the real encoder.
jest.mock('@/ui/utils/transaction', () => {
  const actual = jest.requireActual('@/ui/utils/transaction');
  return {
    ...actual,
    getCustomTxParamsData: jest.fn(actual.getCustomTxParamsData),
  };
});
jest.mock('@/i18n', () => ({}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('@/ui/store', () => ({ useRabbyDispatch: jest.fn() }));
jest.mock('ui/component', () => ({
  Popup: ({ open, title }) => (open ? title : null),
}));
jest.mock(
  '@/ui/views/Approval/components/Actions/components/ViewMore',
  () => () => null
);

const spender = '0x1111111111111111111111111111111111111111';
const unlimited = ethers.constants.MaxUint256.toString();
const erc20 = new ethers.utils.Interface(['function approve(address,uint256)']);
const approve = (amount: string) =>
  erc20.encodeFunctionData('approve', [spender, amount]);
type Props = React.ComponentProps<typeof TokenApprove>;
const token = {
  raw_amount: unlimited,
  symbol: 'TOK',
  decimals: 0,
} as Props['requireData']['token'];
const renderApproval = (onChange?: jest.Mock) =>
  render(
    createElement(TokenApprove, {
      data: { spender, token },
      requireData: {
        token: { ...token, raw_amount: '1', raw_amount_hex_str: '0x1' },
      } as Props['requireData'],
      chain: { isTestnet: false } as Props['chain'],
      engineResults: [],
      raw: { data: approve(unlimited) },
      onChange,
    })
  );

const editIcon = 'svg[data-file="edit-pen-cc.svg"]';
const editor = 'page.signTx.tokenApprove.amountPopupTitle';
const balanceLabel = `${formatAmount('1')} TOK`;

afterEach(() => {
  jest.restoreAllMocks();
});

it('keeps the approval amount and balance shortcut read-only without onChange', () => {
  const encode = jest.mocked(transaction.getCustomTxParamsData);
  encode.mockClear();
  const { container, getByText, queryByText } = renderApproval();
  expect(container.querySelector(editIcon)).toBeNull();
  fireEvent.click(getByText(formatAmount(unlimited)));
  expect(queryByText(editor)).toBeNull();
  const balance = getByText(balanceLabel);
  expect(balance.classList.contains('cursor-pointer')).toBe(false);
  fireEvent.click(balance);
  expect(encode).not.toHaveBeenCalled();
});

it('allows editable approvals to use the balance shortcut and amount editor', () => {
  const onChange = jest.fn();
  const { container, getByText } = renderApproval(onChange);
  expect(container.querySelector(editIcon)).not.toBeNull();
  fireEvent.click(getByText(balanceLabel));
  expect(onChange).toHaveBeenCalledWith({ data: approve('1') });
  fireEvent.click(getByText(formatAmount(unlimited)));
  expect(getByText(editor)).toBeTruthy();
});
