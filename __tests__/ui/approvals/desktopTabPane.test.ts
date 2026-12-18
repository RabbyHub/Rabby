/**
 * Pins the web approvals page's toolbar and footer DOM as both of its parents
 * render it: DesktopManageApprovals (isDesktop false) and DesktopProfile's
 * approvals tab (isDesktop true).
 */
import React from 'react';
import { act } from 'react';
import { VirtuosoMockContext } from 'react-virtuoso';

import { makeApprovalsFixture } from './fixture';
import {
  click,
  clickAndSettle,
  findByText,
  mountPage,
  settle,
} from './harness';

const fixture = makeApprovalsFixture(2);

const renderAll = (element: React.ReactElement) =>
  React.createElement(
    VirtuosoMockContext.Provider,
    { value: { viewportHeight: 1e6, itemHeight: 70 } },
    element
  );

/** Tag, classes, attributes and text of a subtree, one node per line. */
function shapeDom(node: Node, depth = 0): string[] {
  const pad = '  '.repeat(depth);
  if (node.nodeType === Node.TEXT_NODE) {
    const value = (node.textContent || '').replace(/\s+/g, ' ').trim();
    return value ? [`${pad}"${value}"`] : [];
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return [];
  const el = node as Element;
  const attrs = Array.from(el.attributes)
    .map((a) => `${a.name}="${a.value}"`)
    .sort();
  const line = `${pad}<${el.tagName.toLowerCase()}${
    attrs.length ? ` ${attrs.join(' ')}` : ''
  }>`;
  if (el.classList.contains('approvals-manager__table-wrapper')) {
    return [`${line} (tables omitted)`];
  }
  return [
    line,
    ...Array.from(el.childNodes).flatMap((c) => shapeDom(c, depth + 1)),
  ];
}

/** The page root without the header and tables, so toolbar and footer placement shows. */
const shapePane = (root: ParentNode) => {
  const pane = root.querySelector(
    '.approvals-manager, .desktop-approvals-manager'
  )!;
  const main = pane.querySelector(':scope > main')!;
  const footer = pane.querySelector(':scope > .sticky-footer');
  return [
    `<${pane.tagName.toLowerCase()} class="${pane.getAttribute('class')}">`,
    ...shapeDom(main, 1),
    ...(footer ? shapeDom(footer, 1) : []),
  ].join('\n');
};

const contractCheckboxes = (root: ParentNode) =>
  Array.from(
    root.querySelectorAll<HTMLElement>(
      '.J_table_by_contracts [data-index] .column-cell-J_key-selection .am-virtual-table-cell-inner > div'
    )
  );

async function tab(root: ParentNode, label: RegExp) {
  await clickAndSettle(
    findByText(root, '.approvals-manager__table-tools div', label)
  );
}

/** The desktop footer's sticky class is set 500ms after loading ends. */
const waitStickyCheck = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 600));
  });

async function pinToolbarAndFooter(element: React.ReactElement) {
  const page = await mountPage(renderAll(element), fixture, '/', {
    accountType: 'HD Key Tree',
  });
  await waitStickyCheck();
  const out: Record<string, string> = {};
  out.initial = shapePane(page.el);

  await act(async () => click(contractCheckboxes(page.el)[0]));
  await act(async () => click(contractCheckboxes(page.el)[2]));
  await settle(5);
  out.twoContractsSelected = shapePane(page.el);

  await tab(page.el, /^By Assets$/);
  out.assetsTab = shapePane(page.el);

  await tab(page.el, /^EIP-7702/);
  out.eip7702Tab = shapePane(page.el);

  await page.unmount();
  return out;
}

test('web page (isDesktop false): toolbar and footer DOM', async () => {
  const {
    DesktopManageApprovals,
    // eslint-disable-next-line @typescript-eslint/no-var-requires
  } = require('@/ui/views/DesktopManageApprovals');
  const out = await pinToolbarAndFooter(
    React.createElement(DesktopManageApprovals)
  );
  expect(out).toMatchSnapshot();
}, 120000);

test('desktop profile tab (isDesktop true): toolbar and footer DOM', async () => {
  const {
    ApprovalsTabPane,
    // eslint-disable-next-line @typescript-eslint/no-var-requires
  } = require('@/ui/views/DesktopProfile/components/ApprovalsTabPane');
  const out = await pinToolbarAndFooter(
    React.createElement(ApprovalsTabPane, {
      isDesktop: true,
      desktopChain: undefined,
    })
  );
  expect(out).toMatchSnapshot();
}, 120000);
