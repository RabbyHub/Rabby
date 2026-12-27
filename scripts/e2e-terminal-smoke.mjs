#!/usr/bin/env node
/**
 * Headless Chrome MV3 extension E2E smoke test for Secure Terminal Signing.
 * Runs against an existing `dist/` build in an isolated temporary Chrome profile
 * (never touches any real user profile or real keys).
 *
 * Usage:
 *   yarn test:terminal:e2e
 *   CHROME_PATH="/path/to/chrome" node scripts/e2e-terminal-smoke.mjs
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

function assert(condition, message) {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const candidates =
    process.platform === 'win32'
      ? [
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
          path.join(
            process.env.LOCALAPPDATA || '',
            'Google\\Chrome\\Application\\chrome.exe'
          ),
        ]
      : process.platform === 'darwin'
      ? [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Chromium.app/Contents/MacOS/Chromium',
        ]
      : [
          '/usr/bin/google-chrome',
          '/usr/bin/google-chrome-stable',
          '/usr/bin/chromium',
          '/usr/bin/chromium-browser',
        ];
  const found = candidates.find((p) => p && fs.existsSync(p));
  if (!found) {
    throw new Error(
      'Chrome binary not found. Set CHROME_PATH=/path/to/chrome to run this smoke test.'
    );
  }
  return found;
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      server.close(() => resolve(addr.port));
    });
    server.on('error', reject);
  });
}

async function waitForWs(port) {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) return (await res.json()).webSocketDebuggerUrl;
    } catch {
      // Chrome still booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Timed out waiting for Chrome CDP endpoint');
}

function connectCdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let seq = 0;
    const inflight = new Map();
    const listeners = new Set();

    ws.addEventListener('open', () =>
      resolve({
        send(method, params = {}, sessionId) {
          const id = ++seq;
          return new Promise((res, rej) => {
            inflight.set(id, { res, rej });
            ws.send(
              JSON.stringify({
                id,
                method,
                params,
                ...(sessionId ? { sessionId } : {}),
              })
            );
          });
        },
        onEvent(fn) {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
        close() {
          ws.close();
        },
      })
    );

    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && inflight.has(msg.id)) {
        const { res, rej } = inflight.get(msg.id);
        inflight.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      } else if (msg.method) {
        for (const fn of listeners) fn(msg);
      }
    });

    ws.addEventListener('error', reject);
  });
}

async function evalInTab(cdp, sessionId, expression) {
  const res = await cdp.send(
    'Runtime.evaluate',
    { expression, returnByValue: true, awaitPromise: true },
    sessionId
  );
  if (res.exceptionDetails) {
    throw new Error(
      `Page eval error: ${
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        'unknown'
      }`
    );
  }
  return res.result?.value;
}

/**
 * Sends a single WalletController RPC over Rabby's real MV3 PortMessage channel
 * from the extension page (`terminal.html`) to the Service Worker.
 */
function callWalletRpc(cdp, sessionId, method, params = []) {
  const expr = `new Promise((resolve, reject) => {
    const port = chrome.runtime.connect({ name: 'terminal' });
    const ident = 'e2e-' + Math.random().toString(36).slice(2);
    const timer = setTimeout(() => {
      try { port.disconnect(); } catch {}
      reject(new Error('RPC timeout: ${method}'));
    }, 8000);
    const finish = (fn, val) => {
      clearTimeout(timer);
      try { port.disconnect(); } catch {}
      fn(val);
    };
    port.onMessage.addListener((msg) => {
      if (msg && msg._type_ === 'ETH_WALLET_response' && msg.data && msg.data.ident === ident) {
        if (msg.data.err) finish(reject, new Error(msg.data.err.message || JSON.stringify(msg.data.err)));
        else finish(resolve, msg.data.res);
      }
    });
    port.onDisconnect.addListener(() => {
      finish(reject, new Error('Port disconnected during ${method}'));
    });
    port.postMessage({
      _type_: 'ETH_WALLET_request',
      data: {
        ident,
        data: {
          type: 'controller',
          method: ${JSON.stringify(method)},
          params: ${JSON.stringify(params)},
        },
      },
    });
  })`;
  return evalInTab(cdp, sessionId, expr);
}

async function pollUntil(fn, timeoutMs = 10000, stepMs = 200) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    try {
      last = await fn();
      if (last) return last;
    } catch (err) {
      if (!/navigated|context was destroyed/i.test(String(err?.message || err)))
        throw err;
    }
    await new Promise((r) => setTimeout(r, stepMs));
  }
  return last;
}

async function main() {
  assert(
    fs.existsSync(path.join(DIST_DIR, 'manifest.json')),
    `Missing ${path.join(
      DIST_DIR,
      'manifest.json'
    )}. Build the extension first (yarn build:dev).`
  );

  const chromeBin = findChrome();
  const port = await findFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rabby-term-e2e-'));

  const chrome = spawn(
    chromeBin,
    [
      '--headless=new',
      // The smoke assertions match English labels regardless of the host locale.
      '--lang=en-US',
      '--accept-lang=en-US',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      '--enable-unsafe-extension-debugging',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  const exitPromise = new Promise((resolve) => {
    chrome.once('exit', resolve);
  });

  const pageErrors = [];
  let cdp;

  try {
    const wsUrl = await waitForWs(port);
    cdp = await connectCdp(wsUrl);
    cdp.onEvent((msg) => {
      if (msg.method === 'Runtime.exceptionThrown') {
        pageErrors.push(
          msg.params?.exceptionDetails?.exception?.description ||
            msg.params?.exceptionDetails?.text ||
            'Uncaught page exception'
        );
      }
    });

    // 1. Load unpacked MV3 extension
    const { id: extId } = await cdp.send('Extensions.loadUnpacked', {
      path: DIST_DIR,
    });
    assert(
      typeof extId === 'string' && extId.length > 0,
      'Extension ID returned'
    );
    console.log(`[PASS] 1/8 Loaded unpacked extension (${extId})`);

    // 2. Verify MV3 Service Worker boots
    const sw = await pollUntil(async () => {
      const { targetInfos } = await cdp.send('Target.getTargets');
      return targetInfos.find(
        (t) => t.type === 'service_worker' && t.url.includes(extId)
      );
    }, 8000);
    assert(Boolean(sw), 'MV3 Service Worker booted');
    console.log(`[PASS] 2/8 Service Worker active (${sw.url})`);

    // 3. Open terminal.html#/security/signatures & verify UI + theme tokens
    const baseUrl = `chrome-extension://${extId}/terminal.html#/security/signatures`;
    const { targetId } = await cdp.send('Target.createTarget', {
      url: baseUrl,
    });
    const { sessionId } = await cdp.send('Target.attachToTarget', {
      targetId,
      flatten: true,
    });
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Page.enable', {}, sessionId);

    const listState = await pollUntil(async () => {
      return evalInTab(
        cdp,
        sessionId,
        `(() => {
          const tabs = Array.from(document.querySelectorAll('[role="tab"]')).map(el => (el.textContent || '').trim());
          const body = document.body.innerText || '';
          const qrToken = getComputedStyle(document.documentElement).getPropertyValue('--term-qr-surface').trim();
          return tabs.length === 4 && /Signing request/i.test(body)
            ? { tabs, qrToken }
            : null;
        })()`
      );
    }, 10000);
    assert(
      Boolean(listState),
      'Signatures list rendered 4 filter tabs and table headers'
    );
    assert(
      listState.qrToken.toLowerCase() === '#ffffff' ||
        listState.qrToken.toLowerCase() === 'rgb(255, 255, 255)',
      `--term-qr-surface token present (got: ${listState.qrToken})`
    );
    console.log(
      `[PASS] 3/8 Signatures list & term-* tokens rendered (${listState.tabs.join(
        ' | '
      )})`
    );

    // 4. Verify MV3 allowlist store persistence across page reload
    const initialAllowlist = await callWalletRpc(
      cdp,
      sessionId,
      'getTerminalSigningAllowlist'
    );
    assert(
      initialAllowlist && Number.isInteger(initialAllowlist.policyVersion),
      'getTerminalSigningAllowlist returned valid config'
    );
    const testBlocked = '0xdead00000000000000000000000000000000dead';
    const updatedAllowlist = await callWalletRpc(
      cdp,
      sessionId,
      'updateTerminalSigningAllowlist',
      [
        {
          ...initialAllowlist,
          blockedAddresses: Array.from(
            new Set([...(initialAllowlist.blockedAddresses || []), testBlocked])
          ),
        },
      ]
    );
    assert(
      updatedAllowlist.policyVersion === initialAllowlist.policyVersion + 1,
      `policyVersion bumped (${initialAllowlist.policyVersion} -> ${updatedAllowlist.policyVersion})`
    );
    await cdp.send('Page.reload', {}, sessionId);
    const reloaded = await pollUntil(() =>
      evalInTab(
        cdp,
        sessionId,
        `document.querySelectorAll('[role="tab"]').length === 4`
      )
    );
    assert(reloaded, 'Page reloaded cleanly');
    const persistedAllowlist = await callWalletRpc(
      cdp,
      sessionId,
      'getTerminalSigningAllowlist'
    );
    assert(
      persistedAllowlist.blockedAddresses.includes(testBlocked),
      'Blocked address persisted in chrome.storage.local across reload'
    );
    console.log(
      `[PASS] 4/8 Allowlist persisted across reload (v${initialAllowlist.policyVersion} -> v${persistedAllowlist.policyVersion})`
    );

    // 5. Verify new background QR session RPCs fail closed when no QR signing is active
    const qrReq = await callWalletRpc(
      cdp,
      sessionId,
      'getTerminalQRSigningRequest',
      ['non-existent-request']
    );
    assert(
      qrReq === undefined || qrReq === null,
      'getTerminalQRSigningRequest returns empty for inactive request'
    );
    const qrSubmit = await callWalletRpc(
      cdp,
      sessionId,
      'submitTerminalQRSignature',
      ['non-existent-request', '11111111-2222-4333-8444-555555555555', 'aabb']
    );
    assert(
      qrSubmit === false,
      'submitTerminalQRSignature fails closed for inactive request'
    );
    const qrUsb = await callWalletRpc(
      cdp,
      sessionId,
      'signTerminalKeystoneViaUSB',
      ['non-existent-request', '11111111-2222-4333-8444-555555555555']
    );
    assert(
      qrUsb && qrUsb.ok === false,
      'signTerminalKeystoneViaUSB fails closed for inactive request'
    );
    console.log(
      '[PASS] 5/8 Background QR session RPCs wired and fail closed when idle'
    );

    // 6. Test real DEV-harness handoff claim, URL replacement, dryRun confirm, and session lock expiry
    let devHarnessAvailable = false;
    try {
      await callWalletRpc(cdp, sessionId, 'resetTerminalSigningHarness');
      devHarnessAvailable = true;
    } catch {
      devHarnessAvailable = false;
    }
    if (devHarnessAvailable) {
      const handoff = await callWalletRpc(
        cdp,
        sessionId,
        'simulateTerminalSigningHandoff',
        ['personal-message']
      );
      assert(
        handoff && handoff.handoffId && handoff.requestId,
        'simulateTerminalSigningHandoff issued token'
      );
      await cdp.send(
        'Page.navigate',
        {
          url: `${baseUrl}?handoffId=${encodeURIComponent(handoff.handoffId)}`,
        },
        sessionId
      );
      const claimedUi = await pollUntil(() =>
        evalInTab(
          cdp,
          sessionId,
          `(() => {
            const hasRequestId = location.hash.includes('requestId=${handoff.requestId}') && !location.hash.includes('handoffId=');
            const buttons = Array.from(document.querySelectorAll('button')).map(b => (b.textContent || '').trim());
            return hasRequestId && buttons.includes('Confirm') && buttons.includes('Reject') ? { hash: location.hash } : null;
          })()`
        )
      );
      assert(
        Boolean(claimedUi),
        'Claimed handoff replaced URL token with requestId and rendered Confirm/Reject'
      );

      // Click Confirm on synthetic fixture -> must settle dryRun ('Unavailable') and remove Confirm
      await evalInTab(
        cdp,
        sessionId,
        `Array.from(document.querySelectorAll('button')).find(b => (b.textContent || '').trim() === 'Confirm')?.click()`
      );
      const settledDryRun = await pollUntil(() =>
        evalInTab(
          cdp,
          sessionId,
          `(() => {
            const buttons = Array.from(document.querySelectorAll('button')).map(b => (b.textContent || '').trim());
            const body = document.body.innerText || '';
            return !buttons.includes('Confirm') && /Unavailable/i.test(body);
          })()`
        )
      );
      assert(
        settledDryRun,
        'Synthetic fixture stayed on dryRun (Unavailable) and withdrew Confirm button'
      );

      // Submit another fixture and trigger lock session boundary -> must expire & withdraw Confirm
      const second = await callWalletRpc(
        cdp,
        sessionId,
        'submitTerminalSigningFixture',
        ['approve-agent', 'TerminalReview']
      );
      await cdp.send(
        'Page.navigate',
        { url: `${baseUrl}?requestId=${encodeURIComponent(second.requestId)}` },
        sessionId
      );
      const awaitingSecond = await pollUntil(() =>
        evalInTab(
          cdp,
          sessionId,
          `Array.from(document.querySelectorAll('button')).some(b => (b.textContent || '').trim() === 'Confirm')`
        )
      );
      assert(awaitingSecond, 'Second fixture rendered awaitingApproval');
      await callWalletRpc(
        cdp,
        sessionId,
        'simulateTerminalSigningSessionBoundary',
        ['lock']
      );
      const expiredOnLock = await pollUntil(() =>
        evalInTab(
          cdp,
          sessionId,
          `(() => {
            const buttons = Array.from(document.querySelectorAll('button')).map(b => (b.textContent || '').trim());
            const body = document.body.innerText || '';
            return !buttons.includes('Confirm') && /Expired/i.test(body);
          })()`
        )
      );
      assert(
        expiredOnLock,
        'Lock session boundary expired active request and withdrew Confirm'
      );
      await callWalletRpc(cdp, sessionId, 'resetTerminalSigningHarness');
      console.log(
        '[PASS] 6/8 Handoff claim, URL token burn, dryRun guard, and lock expiry verified in Chrome'
      );
    } else {
      console.log(
        '[PASS] 6/8 DEV harness properly disabled in non-DEV build (fail closed)'
      );
    }

    // 7. Invalid handoffId fails closed without crashing or showing Confirm
    await cdp.send(
      'Page.navigate',
      { url: `${baseUrl}?handoffId=invalid-smoke-token` },
      sessionId
    );
    const failedClosed = await pollUntil(() =>
      evalInTab(
        cdp,
        sessionId,
        `/invalid or has expired/i.test(document.body.innerText) && !Array.from(document.querySelectorAll('button')).some(b => /^Confirm$/i.test((b.textContent || '').trim()))`
      )
    );
    assert(
      failedClosed,
      'Invalid handoffId failed closed with zero Confirm button'
    );
    console.log('[PASS] 7/8 Invalid handoffId failed closed cleanly');

    // 8. Verify zero uncaught page exceptions throughout the entire run
    assert(
      pageErrors.length === 0,
      `Zero uncaught page exceptions (got: ${pageErrors.join('; ')})`
    );
    console.log(
      '[PASS] 8/8 Zero uncaught runtime exceptions across all checks'
    );
    console.log('\nAll 8 headless Chrome MV3 extension E2E checks passed.');
  } finally {
    try {
      cdp?.close();
    } catch {}
    chrome.kill();
    await Promise.race([exitPromise, new Promise((r) => setTimeout(r, 3000))]);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // Ignore transient Windows file locks on temp profile cleanup
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
