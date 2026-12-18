/**
 * CPU cost of the two approvals pages on one large account, driven through the
 * DOM so the same script measures any implementation behind them.
 *
 *   BENCH_SCALE=10 BENCH_RUNS=5 npx jest --testMatch '**\/approvalsPages.bench.ts' --runInBand
 *
 * Each scenario reports process CPU ms (user + system), so time spent idle
 * waiting on debounces and timers does not count.
 */
import React from 'react';
import { act } from 'react';
import { VirtuosoMockContext } from 'react-virtuoso';

import { makeApprovalsFixture } from './fixture';
import { click, mountPage, settle } from './harness';

const SCALE = Number(process.env.BENCH_SCALE || 10);
const RUNS = Number(process.env.BENCH_RUNS || 3);

const cpuMs = () => {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
};

async function measure(fn: () => Promise<void>) {
  const start = cpuMs();
  await fn();
  return cpuMs() - start;
}

const results: Record<string, number[]> = {};
const record = (name: string, ms: number) => {
  (results[name] = results[name] || []).push(ms);
};

afterAll(() => {
  const rows = Object.entries(results).map(([name, list]) => {
    const sorted = [...list].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    return `${name.padEnd(22)} median ${median
      .toFixed(0)
      .padStart(6)} ms  range ${sorted[0].toFixed(0)}-${sorted[
      sorted.length - 1
    ].toFixed(0)}  n=${sorted.length}  raw ${list
      .map((ms) => ms.toFixed(1))
      .join(',')}`;
  });
  // eslint-disable-next-line no-console
  console.log(`scale=${SCALE}\n${rows.join('\n')}`);
});

const fixture = makeApprovalsFixture(SCALE);

function textMatches(root: ParentNode, re: RegExp) {
  return Array.from(root.querySelectorAll<HTMLElement>('div, span')).filter(
    (el) => el.children.length <= 1 && re.test(el.textContent || '')
  );
}

/** The "N approvals" openers, one per popup card. */
const popupOpeners = (root: ParentNode) =>
  textMatches(root, /^\d+ approvals?$/);

test('popup page', async () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { ManageApprovals } = require('@/ui/views/ManageApprovals');

  for (let run = 0; run < RUNS; run++) {
    let page!: Awaited<ReturnType<typeof mountPage>>;
    record(
      'popup.load',
      await measure(async () => {
        page = await mountPage(
          React.createElement(
            VirtuosoMockContext.Provider,
            { value: { viewportHeight: 800, itemHeight: 64 } },
            React.createElement(ManageApprovals)
          ),
          fixture
        );
      })
    );
    const cards = popupOpeners(page.el);
    expect(cards.length).toBeGreaterThan(10);

    record(
      'popup.toggle',
      (await measure(async () => {
        for (let i = 0; i < 5; i++) {
          // the left half of the card toggles its selection
          await act(async () =>
            click(cards[i].parentElement!.firstElementChild!)
          );
        }
      })) / 5
    );

    expect(page.el.querySelectorAll('.is-selected').length).toBe(5);

    record(
      'popup.openDetail',
      await measure(async () => {
        await act(async () => click(cards[0]));
        await settle(5);
      })
    );
    expect(
      document.querySelector(
        '.ant-drawer-open, .ant-popup-open, [role="dialog"]'
      )
    ).toBeTruthy();

    const assetsTab = Array.from(
      page.el.querySelectorAll<HTMLElement>('.ant-tabs-tab-btn')
    ).find((el) => el.textContent === 'By Assets')!;
    record(
      'popup.assetsTab',
      await measure(async () => {
        await act(async () => click(assetsTab));
        await settle(5);
      })
    );
    expect(
      popupOpeners(page.el.querySelector('.ant-tabs-content-active')!).length
    ).toBeGreaterThan(10);

    await page.unmount();
  }
}, 600000);

test('web page', async () => {
  const {
    DesktopManageApprovals,
    // eslint-disable-next-line @typescript-eslint/no-var-requires
  } = require('@/ui/views/DesktopManageApprovals');

  const element = React.createElement(
    VirtuosoMockContext.Provider,
    { value: { viewportHeight: 800, itemHeight: 70 } },
    React.createElement(DesktopManageApprovals)
  );

  for (let run = 0; run < RUNS; run++) {
    let page!: Awaited<ReturnType<typeof mountPage>>;
    record(
      'web.load',
      await measure(async () => {
        page = await mountPage(element, fixture, '/desktop/manage-approvals');
      })
    );

    const visibleRowCheckboxes = () =>
      Array.from(
        page.el.querySelectorAll<HTMLElement>(
          '.J_table_by_contracts [data-index] .J_selection .am-virtual-table-cell-inner > div'
        )
      );
    expect(visibleRowCheckboxes().length).toBeGreaterThan(5);

    record(
      'web.toggle',
      (await measure(async () => {
        for (let i = 0; i < 5; i++) {
          await act(async () => click(visibleRowCheckboxes()[i]));
        }
      })) / 5
    );

    expect(
      page.el.querySelectorAll(
        '.J_table_by_contracts [data-index] .J_selection .J_checked'
      ).length
    ).toBe(5);

    record(
      'web.selectAll',
      await measure(async () => {
        await act(async () =>
          click(
            page.el.querySelector(
              '.J_table_by_contracts thead .J_selection > div'
            )!
          )
        );
      })
    );

    record(
      'web.openDetail',
      await measure(async () => {
        await act(async () =>
          click(
            page.el.querySelectorAll(
              '.J_table_by_contracts [data-index] .column-cell-J_key-contract'
            )[0]
          )
        );
        await settle(5);
      })
    );
    expect(document.querySelector('.ant-modal')).toBeTruthy();

    const search = page.el.querySelector<HTMLInputElement>(
      '.search-input input'
    )!;
    record(
      'web.search',
      await measure(async () => {
        await act(async () => {
          const setter = Object.getOwnPropertyDescriptor(
            HTMLInputElement.prototype,
            'value'
          )!.set!;
          setter.call(search, 'protocol eth 1');
          search.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await settle(300);
      })
    );
    const rows = page.el.querySelectorAll('.J_table_by_contracts [data-index]');
    expect(rows.length).toBeGreaterThan(0);
    rows.forEach((row) =>
      expect((row.textContent || '').toLowerCase()).toContain('protocol eth 1')
    );

    await page.unmount();
  }
}, 600000);
