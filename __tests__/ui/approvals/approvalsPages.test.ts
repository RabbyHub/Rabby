/**
 * Pins what both approvals pages show and what they hand to the wallet or the
 * router, on one deterministic account. Every row is rendered (the virtuoso
 * viewport is taller than any list, and the tables' list does not virtualize),
 * so the snapshots cover full orderings.
 */
import path from 'path';
import React from 'react';
import { act } from 'react';
import { useLocation } from 'react-router';
import { VirtuosoMockContext } from 'react-virtuoso';

import { makeApprovalsFixture } from './fixture';
import {
  click,
  clickAndSettle,
  findByText,
  mountPage,
  settle,
  text,
  WalletCall,
} from './harness';

const fixture = makeApprovalsFixture(2);

// antd's virtual tables draw only the rows that fit their height. Mock the
// virtual list antd's rc-table itself loads, wherever yarn installs it:
// neither package is ours to name directly.
const virtualListPath = require.resolve('@rc-component/virtual-list', {
  paths: [
    path.dirname(
      require.resolve('@rc-component/table', {
        paths: [path.dirname(require.resolve('antd'))],
      })
    ),
  ],
});
jest.doMock(virtualListPath, () => {
  const actual = jest.requireActual(virtualListPath);
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { createElement, forwardRef } = require('react');
  return {
    ...actual,
    __esModule: true,
    default: forwardRef((props: object, ref: unknown) =>
      createElement(actual.default, { ...props, virtual: false, ref })
    ),
  };
});

// Rows show relative times ("3 years ago"); fake only the clock so they hold still.
// @types/jest 27 predates Jest 29's options object.
const useFakeClock = (jest.useFakeTimers as unknown) as (
  config: object
) => void;
beforeAll(() => {
  useFakeClock({
    now: new Date('2026-12-01T00:00:00Z'),
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
});
afterAll(() => jest.useRealTimers());

const renderAll = (element: React.ReactElement) =>
  React.createElement(
    VirtuosoMockContext.Provider,
    { value: { viewportHeight: 1e6, itemHeight: 70 } },
    element
  );

const shapeRevokeItems = (list: unknown) => JSON.parse(JSON.stringify(list));

/** Wallet calls that revoke or sign; reads such as requestKeyring vary with render count. */
const revokeCalls = (calls: WalletCall[]) =>
  calls
    .filter((c) => /revoke|send|sign/i.test(c.method))
    .map((c) => ({ method: c.method, args: shapeRevokeItems(c.args) }));

const shapeDataSource = (list: any[]) =>
  list.map((spender) => ({
    spender: spender.id,
    permit2: spender.permit2_id || null,
    asset: `${spender.$assetParent?.type}:${spender.$assetParent?.chain}:${spender.$assetParent?.id}`,
  }));

/* ------------------------------------------------------------------ popup */

/** The "N approvals" opener of each popup card, in DOM order. */
const popupOpeners = (root: ParentNode) =>
  Array.from(root.querySelectorAll<HTMLElement>('div')).filter(
    (el) => el.children.length <= 1 && /^\d+ approvals?$/.test(text(el))
  );
const popupCard = (opener: HTMLElement) => opener.parentElement!.parentElement!;
const activePane = (root: ParentNode) =>
  root.querySelector('.ant-tabs-content-active')!;
const popupCardTexts = (root: ParentNode) =>
  popupOpeners(activePane(root)).map((o) => text(popupCard(o)));

async function togglePopupCard(root: ParentNode, index: number) {
  const opener = popupOpeners(activePane(root))[index];
  await act(async () => click(opener.parentElement!.firstElementChild!));
}

/** The open detail popup; a closed one can keep its open class in jsdom, so take the last. */
const popupDrawer = () =>
  Array.from(
    document.querySelectorAll<HTMLElement>('.ant-drawer-open .ant-drawer-body')
  ).pop()!;

/** Opens a card's detail popup and returns its text. */
async function openPopupDetail(root: ParentNode, index: number) {
  await clickAndSettle(popupOpeners(activePane(root))[index]);
  return text(popupDrawer());
}

async function popupTab(root: ParentNode, label: RegExp) {
  await clickAndSettle(findByText(root, '.ant-tabs-tab-btn', label));
}

const popupRevokeButton = (root: ParentNode) =>
  findByText(root, 'footer button', /^Revoke/);

// Records the state of each navigation to the batch revoke page.
const BatchRevokeRoute = ({ routed }: { routed: any[] }) => {
  const location = useLocation();
  React.useEffect(() => {
    if (location.pathname === '/revoke-approvals/batch-revoke') {
      routed.push(location.state);
    }
  }, [location, routed]);
  return null;
};

function mountPopup(accountType: string, calls: WalletCall[], routed: any[]) {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { ManageApprovals } = require('@/ui/views/ManageApprovals');
  return mountPage(
    renderAll(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(ManageApprovals),
        React.createElement(BatchRevokeRoute, { routed })
      )
    ),
    fixture,
    '/revoke-approvals',
    { accountType, calls }
  );
}

test('popup page: lists, detail, selection and revoke hand-off', async () => {
  const calls: WalletCall[] = [];
  const routed: any[] = [];
  const page = await mountPopup('HD Key Tree', calls, routed);
  const out: Record<string, unknown> = {};

  out.contracts = popupCardTexts(page.el);

  await togglePopupCard(page.el, 0);
  await togglePopupCard(page.el, 3);
  await togglePopupCard(page.el, 3);
  await togglePopupCard(page.el, 4);

  out.contractDetail = await openPopupDetail(page.el, 5);
  await clickAndSettle(
    findByText(popupDrawer(), 'button, div, span', /^Select All$/)
  );
  await clickAndSettle(findByText(popupDrawer(), 'button', /^Confirm$/));

  out.partialDetail = await openPopupDetail(page.el, 6);
  await clickAndSettle(
    findByText(popupDrawer(), 'button, div, span', /^Select All$/)
  );
  const rowButtons = popupDrawer().querySelectorAll(
    'div.flex-1.justify-between'
  );
  await clickAndSettle(rowButtons[0]);
  await clickAndSettle(findByText(popupDrawer(), 'button', /^Confirm$/));

  out.contractsAfterSelection = popupCardTexts(page.el).slice(0, 8);
  out.selectedCards = Array.from(page.el.querySelectorAll('.is-selected')).map(
    text
  );
  out.revokeButton = text(popupRevokeButton(page.el));

  await clickAndSettle(popupRevokeButton(page.el));
  expect(routed).toHaveLength(1);
  out.contractBatchRoute = {
    revokeList: shapeRevokeItems(routed[0].revokeList),
    dataSource: shapeDataSource(routed[0].dataSource),
  };

  await popupTab(page.el, /^By Assets$/);
  out.assets = popupCardTexts(page.el);
  await togglePopupCard(page.el, 1);
  await togglePopupCard(page.el, 4);
  out.assetDetail = await openPopupDetail(page.el, 2);
  await clickAndSettle(
    findByText(popupDrawer(), 'button, div, span', /^Select All$/)
  );
  await clickAndSettle(findByText(popupDrawer(), 'button', /^Confirm$/));
  out.assetRevokeButton = text(popupRevokeButton(page.el));
  await clickAndSettle(popupRevokeButton(page.el));
  expect(routed).toHaveLength(2);
  out.assetBatchRoute = {
    revokeList: shapeRevokeItems(routed[1].revokeList),
    dataSource: shapeDataSource(routed[1].dataSource),
  };

  await popupTab(page.el, /^EIP-7702/);
  out.eip7702 = text(activePane(page.el));
  out.eip7702Tab = text(findByText(page.el, '.ant-tabs-tab-btn', /^EIP-7702/));

  out.walletCalls = revokeCalls(calls);
  expect(out).toMatchSnapshot();
  await page.unmount();
}, 120000);

test('popup page: legacy account revokes through wallet.revoke', async () => {
  const calls: WalletCall[] = [];
  const routed: any[] = [];
  const page = await mountPopup('WalletConnect', calls, routed);

  await togglePopupCard(page.el, 1);
  await togglePopupCard(page.el, 2);
  await clickAndSettle(popupRevokeButton(page.el));

  expect(routed).toHaveLength(0);
  expect(revokeCalls(calls)).toMatchSnapshot();
  await page.unmount();
}, 120000);

test('popup batch revoke page renders the handed-off list', async () => {
  const calls: WalletCall[] = [];
  const routed: any[] = [];
  const popup = await mountPopup('HD Key Tree', calls, routed);
  await togglePopupCard(popup.el, 0);
  await togglePopupCard(popup.el, 1);
  await togglePopupCard(popup.el, 2);
  await clickAndSettle(popupRevokeButton(popup.el));
  const state = routed[0];
  await popup.unmount();

  const {
    ManageBatchRevokeApprovals,
    // eslint-disable-next-line @typescript-eslint/no-var-requires
  } = require('@/ui/views/ManageBatchApprovals');
  const page = await mountPage(
    React.createElement(ManageBatchRevokeApprovals),
    fixture,
    { pathname: '/revoke-approvals/batch-revoke', state },
    { accountType: 'HD Key Tree', calls }
  );
  expect(text(page.el)).toMatchSnapshot();
  await page.unmount();
}, 120000);

/* -------------------------------------------------------------------- web */

const webRows = (root: ParentNode, table: string) =>
  Array.from(root.querySelectorAll(`.${table} [data-row-key]`)).map(text);

const webCheckboxes = (root: ParentNode, table: string) =>
  Array.from(
    root.querySelectorAll<HTMLElement>(
      `.${table} [data-row-key] .column-cell-J_key-selection .am-virtual-table-cell-inner > div`
    )
  );

const webHeaderState = (root: ParentNode, table: string) =>
  root
    .querySelector(`.${table} thead th:first-child svg`)
    ?.getAttribute('class');

const webModal = () =>
  Array.from(document.querySelectorAll<HTMLElement>('.ant-modal')).pop()!;

function mountWeb(accountType: string, calls: WalletCall[]) {
  const {
    DesktopManageApprovals,
    // eslint-disable-next-line @typescript-eslint/no-var-requires
  } = require('@/ui/views/DesktopManageApprovals');
  return mountPage(
    React.createElement(DesktopManageApprovals),
    fixture,
    '/desktop/manage-approvals',
    { accountType, calls }
  );
}

async function webTab(root: ParentNode, label: RegExp) {
  await clickAndSettle(
    findByText(root, '.approvals-manager__table-tools div', label)
  );
}

async function webSearch(root: ParentNode, value: string) {
  const input = root.querySelector<HTMLInputElement>('.search-input input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value'
    )!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settle(300);
}

test('web page: tables, modal, selection and revoke', async () => {
  const calls: WalletCall[] = [];
  const page = await mountWeb('WalletConnect', calls);
  const out: Record<string, unknown> = {};

  out.contracts = webRows(page.el, 'J_table_by_contracts');
  out.assets = webRows(page.el, 'J_table_by_assets');
  out.eip7702 = webRows(page.el, 'J_table_by_eip_7702');

  await act(async () =>
    click(webCheckboxes(page.el, 'J_table_by_contracts')[0])
  );
  await act(async () =>
    click(webCheckboxes(page.el, 'J_table_by_contracts')[3])
  );
  out.headerAfterTwo = webHeaderState(page.el, 'J_table_by_contracts');

  await clickAndSettle(
    page.el.querySelectorAll(
      '.J_table_by_contracts [data-row-key] .column-cell-J_key-contract'
    )[5]
  );
  out.contractModal = text(webModal());
  await clickAndSettle(findByText(webModal(), 'div, span', /^Select All$/));
  await clickAndSettle(findByText(webModal(), 'button', /^Confirm/));

  out.checkedRows = webCheckboxes(page.el, 'J_table_by_contracts').map((el) =>
    el.querySelector('svg')!.getAttribute('class')
  );
  out.revokeButton = text(findByText(page.el, 'button', /^Revoke/));
  await clickAndSettle(findByText(page.el, 'button', /^Revoke/));
  out.contractRevoke = revokeCalls(calls);
  calls.length = 0;

  await act(async () =>
    click(webCheckboxes(page.el, 'J_table_by_contracts')[1])
  );
  await webTab(page.el, /^By Assets$/);
  const assetCells = page.el.querySelectorAll(
    '.J_table_by_assets [data-row-key] .column-cell-J_key-asset'
  );
  await act(async () => click(assetCells[0]));
  await act(async () => click(assetCells[2]));
  out.assetChecked = webCheckboxes(page.el, 'J_table_by_assets').map((el) =>
    el.querySelector('svg')!.getAttribute('class')
  );
  out.assetHeader = webHeaderState(page.el, 'J_table_by_assets');
  out.assetRevokeButton = text(findByText(page.el, 'button', /^Revoke/));
  await clickAndSettle(findByText(page.el, 'button', /^Revoke/));
  out.assetRevoke = revokeCalls(calls);

  await act(async () =>
    click(
      page.el.querySelector('.J_table_by_assets thead th:first-child > div')!
    )
  );
  out.assetHeaderAfterSelectAll = webHeaderState(page.el, 'J_table_by_assets');
  out.assetRevokeButtonAfterSelectAll = text(
    findByText(page.el, 'button', /^Revoke/)
  );

  await webTab(page.el, /^By Contracts$/);
  await act(async () =>
    click(
      page.el.querySelector('.J_table_by_contracts thead th:first-child > div')!
    )
  );
  out.contractHeaderAfterSelectAll = webHeaderState(
    page.el,
    'J_table_by_contracts'
  );
  out.contractRevokeButtonAfterSelectAll = text(
    findByText(page.el, 'button', /^Revoke/)
  );

  await webSearch(page.el, 'protocol bsc 1');
  out.searchContracts = webRows(page.el, 'J_table_by_contracts');
  await webTab(page.el, /^By Assets$/);
  await webSearch(page.el, 't1');
  out.searchAssets = webRows(page.el, 'J_table_by_assets');

  await webTab(page.el, /^EIP-7702/);
  out.eip7702Tools = text(
    page.el.querySelector('.approvals-manager__table-tools')
  );

  expect(out).toMatchSnapshot();
  await page.unmount();
}, 120000);

test('web page: batch revoke modal for a mnemonic account', async () => {
  const calls: WalletCall[] = [];
  const page = await mountWeb('HD Key Tree', calls);

  await act(async () =>
    click(webCheckboxes(page.el, 'J_table_by_contracts')[0])
  );
  await act(async () =>
    click(webCheckboxes(page.el, 'J_table_by_contracts')[2])
  );
  await clickAndSettle(findByText(page.el, 'button', /^Revoke/));
  const confirm = webModal();
  const out: Record<string, unknown> = { confirm: text(confirm) };
  await clickAndSettle(findByText(confirm, 'button', /Batch revoke/i));
  out.batchModal = text(webModal());
  out.walletCalls = revokeCalls(calls);

  expect(out).toMatchSnapshot();
  await page.unmount();
}, 120000);
