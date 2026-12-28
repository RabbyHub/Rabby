import { run } from './runner.mjs';
import assert from 'node:assert/strict';
await run(
  {
    entry: 'fixture.jsx',
    adapter: 'deposit-adapter.js',
    icons: /as RcIcon(Check|Swap|Bridge|GasTopUp)CC /,
  },
  async (scenario, capture) => {
    const open = async (...args) => {
      const p = await scenario(...args);
      await p.getByRole('tab', { name: 'Perps' }).click();
      return p;
    };

    const input = (p) => p.getByRole('textbox');
    const button = (p, name) => p.getByRole('button', { name, exact: true });
    const expectText = (p, text) =>
      p.getByText(text, { exact: true }).waitFor();
    const calls = (p) => p.evaluate(() => window.fixture.calls);
    const checkLayout = async (p, name) => {
      await capture(p, name);
      const clipped = await p
        .locator('section, [role=tabpanel], [role=tab] span, button')
        .evaluateAll((nodes) =>
          nodes
            .filter((n) => n.scrollWidth > n.clientWidth + 1 && n.clientWidth)
            .map((n) => n.textContent.slice(0, 24))
        );
      assert.deepEqual(clipped, [], name + ' overflow');
    };
    const p = await open();
    await input(p).waitFor();
    await checkLayout(p, 'direct');
    for (const [v, msg] of [
      ['4.99', 'Minimum deposit 5 USDC'],
      ['21', 'Insufficient balance'],
      ['5.0000001', 'Enter a valid amount.'],
    ]) {
      await input(p).fill(v);
      await p.getByRole('alert').getByText(msg, { exact: true }).waitFor();
      assert(await button(p, 'Review deposit').isDisabled());
    }
    await button(p, 'Max').click();
    assert.equal(await input(p).inputValue(), '20.25');
    await button(p, 'Review deposit').click();
    await expectText(p, '20.25 USDC');
    await checkLayout(p, 'review');
    for (const width of [320, 376, 400, 420, 448, 520]) {
      await p.setViewportSize({ width, height: 540 });
      await checkLayout(p, 'width-' + width);
    }
    assert.deepEqual(await calls(p), []);
    await button(p, 'Edit amount').click();
    await input(p).fill('5');
    await button(p, 'Review deposit').click();
    await button(p, 'Confirm deposit').click();
    await expectText(p, 'Confirmed on-chain. Check Perps for credit.');
    assert.deepEqual(await calls(p), [
      { steps: 1, useTerminalSigning: true, revision: 'dry-run' },
    ]);
    await p.close();
    console.log('PASS direct, limits, Max, edit, simulated receipt');
    for (const [state, msg] of [
      [
        { mismatch: true },
        'Switch the Perps account to the current wallet address.',
      ],
      [
        { chain: 'eth', unsupported: true },
        'This token or network is not supported.',
      ],
      [{ noGas: true }, 'Insufficient network gas balance'],
    ]) {
      const page = await open(state, 360, 430);
      if (state.noGas) await input(page).fill('6');
      await page.getByText(msg).waitFor();
      await checkLayout(page, Object.keys(state).pop());
      assert.deepEqual(await calls(page), []);
      await page.close();
    }
    console.log('PASS account, unsupported token and gas');
    for (const [chain, steps] of [
      ['eth', 3],
      ['hyper', 2],
    ]) {
      const page = await open(
        { chain, partial: true },
        chain === 'eth' ? 390 : 560,
        chain === 'eth' ? 445 : 625
      );
      await input(page).fill('10');
      await button(page, 'Review deposit').click();
      await page.getByText('Confirming also authorizes').waitFor();
      if (chain === 'eth') await expectText(page, '9.85 USDC');
      await checkLayout(page, chain);
      await button(page, 'Confirm deposit').scrollIntoViewIfNeeded();
      await capture(page, chain + '-actions');
      await button(page, 'Confirm deposit').click();
      await page.getByText('Deposit interrupted').waitFor();
      await expectText(page, '0x' + '01'.repeat(32));
      assert.deepEqual(await calls(page), [
        { steps, useTerminalSigning: true, revision: 'dry-run' },
      ]);
      await page.close();
      console.log('PASS ' + chain + ' approval and interrupted batch');
    }
    const zh = await open({ zh: true, hidden: true }, 350, 480);
    await input(zh).fill('6');
    await button(zh, '核对充值').click();
    await button(zh, '确认充值').waitFor();
    await checkLayout(zh, 'zh');
    await zh.evaluate(() => {
      window.fixture.revision = 'changed';
    });
    await button(zh, '确认充值').click();
    await zh.getByRole('alert').waitFor();
    assert.deepEqual(await calls(zh), []);
    await zh.close();
    console.log('PASS Chinese review and changed session');

    const native = await open({ native: true, chain: 'eth' });
    await button(native, 'Max').click();
    assert.equal(await input(native).inputValue(), '0.999');
    await button(native, 'Review deposit').click();
    await button(native, 'Confirm deposit').waitFor();
    assert.deepEqual(await calls(native), []);
    await native.close();
    const enough = await open({ chain: 'hyper', allowance: '10000000' });
    await input(enough).fill('10');
    await button(enough, 'Review deposit').click();
    await button(enough, 'Confirm deposit').click();
    assert.equal((await calls(enough))[0].steps, 1);
    await enough.close();
    console.log('PASS native Max reserve and sufficient allowance');
    const stale = await open();
    await stale.clock.install();
    await input(stale).fill('6');
    await button(stale, 'Review deposit').click();
    await button(stale, 'Confirm deposit').waitFor();
    await stale.clock.fastForward(31000);
    await stale.getByText('Quote expired.', { exact: false }).waitFor();
    assert.deepEqual(await calls(stale), []);
    await stale.close();
    console.log('PASS 30s expiry');
  }
);
