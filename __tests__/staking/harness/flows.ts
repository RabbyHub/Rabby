import React from 'react';

import { env } from './env';
import {
  SUBMIT_TIME,
  allButtons,
  click,
  clickSheetButton,
  freezeClockAt,
  hasText,
  mountPage,
  openSheet,
  settle,
  waitFor,
} from './render';

// User-level steps shared by the Detail page tests.

export const DEPOSIT = 'page.staking.actions.deposit';
export const WITHDRAW = 'page.staking.actions.withdraw';
export const CLAIM = 'page.staking.actions.claim';
export const PENDING = 'page.staking.portfolio.pending';
export const SUBMIT_FAILED = 'page.staking.actionModal.submitFailed';

/** Tx deadline the pages derive from the frozen submit time (20 minutes). */
export const DEADLINE = String(SUBMIT_TIME / 1000 + 20 * 60);

/** The hash the mocked signer handed out last, i.e. the main tx's hash. */
export const lastIssuedHash = () =>
  `0x${env.hashCounter.toString(16).padStart(64, '0')}`;

/** Buttons on the page itself, outside any open sheet. */
export const pageButtons = (text: string) =>
  allButtons(text).filter((button) => !button.closest('[role="dialog"]'));

export const openDetail = async (
  Detail: React.ComponentType,
  poolId: string,
  { holding = false } = {}
) => {
  const page = mountPage(Detail, `/staking/detail?pool_id=${poolId}`);
  await waitFor(() => hasText('page.staking.tabs.about'), {
    what: 'detail page',
  });
  if (holding) {
    await waitFor(() => pageButtons(WITHDRAW).length > 0, {
      what: 'portfolio actions',
    });
  }
  await settle(100);
  return page;
};

/** Clicks the `index`th page button labelled `text` and waits for its sheet. */
export const openSheetFrom = async (text: string, index = 0) => {
  const button = await waitFor(() => pageButtons(text)[index], {
    what: `page button "${text}" #${index}`,
  });
  click(button);
  await waitFor(() => openSheet(), { what: 'action sheet' });
  // Token balances and on-chain quotes load after the sheet opens.
  await settle(200);
};

/** Pins the clock, then presses the sheet's submit button. */
export const submitSheet = async (label: string) => {
  freezeClockAt();
  await clickSheetButton(label);
  await settle(200);
};
