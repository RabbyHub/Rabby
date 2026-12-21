#!/usr/bin/env node
/**
 * Optional headless Chrome MV3 extension smoke test for Secure Terminal Signing.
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
      `Page eval error: ${res.exceptionDetails.text || 'unknown'}`
    );
  }
  return res.result?.value;
}

async function pollUntil(fn, timeoutMs = 10000, stepMs = 200) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await fn();
    if (last) return last;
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
    console.log(`[PASS] 1/6 Loaded unpacked extension (${extId})`);

    // 2. Verify MV3 Service Worker boots
    const sw = await pollUntil(async () => {
      const { targetInfos } = await cdp.send('Target.getTargets');
      return targetInfos.find(
        (t) => t.type === 'service_worker' && t.url.includes(extId)
      );
    }, 8000);
    assert(Boolean(sw), 'MV3 Service Worker booted');
    console.log(`[PASS] 2/6 Service Worker active (${sw.url})`);

    // 3. Open terminal.html#/security/signatures
    const baseUrl = `chrome-extension://${extId}/terminal.html#/security/signatures`;
    const { targetId } = await cdp.send('Target.createTarget', {
      url: baseUrl,
    });
    const { sessionId } = await cdp.send('Target.attachToTarget', {
      targetId,
      flatten: true,
    });
    await cdp.send('Runtime.enable', {}, sessionId);

    // 4. Verify 4 filter tabs, table headers and Allowlist button render
    const listState = await pollUntil(async () => {
      const snap = await evalInTab(
        cdp,
        sessionId,
        `(() => {
          const tabs = Array.from(document.querySelectorAll('[role="tab"]')).map(el => (el.textContent || '').trim());
          const hasAllowlist = Array.from(document.querySelectorAll('button')).some(b => /Allowlist/i.test(b.textContent || ''));
          return tabs.length === 4 && hasAllowlist ? { tabs, hasAllowlist, text: document.body.innerText } : null;
        })()`
      );
      return snap;
    }, 10000);
    assert(
      Boolean(listState),
      'Signatures list rendered 4 tabs + Allowlist button'
    );
    console.log(
      `[PASS] 3/6 Signatures list rendered (${listState.tabs.join(' | ')})`
    );

    // 5. Open AllowlistDrawer, add a blocked spender, verify policyVersion bumps and persists across reload
    await evalInTab(
      cdp,
      sessionId,
      `Array.from(document.querySelectorAll('button')).find(b => /Allowlist/i.test(b.textContent || ''))?.click()`
    );
    const drawerReady = await pollUntil(() =>
      evalInTab(
        cdp,
        sessionId,
        `/Policy version\\s*\\d+/i.test(document.body.innerText) && /Blocked/i.test(document.body.innerText)`
      )
    );
    assert(drawerReady, 'AllowlistDrawer opened via MV3 background RPC');

    const initialVersion = await evalInTab(
      cdp,
      sessionId,
      `Number((document.body.innerText.match(/Policy version\\s*(\\d+)/i) || [])[1] || 0)`
    );
    assert(
      initialVersion >= 1,
      `Valid initial policyVersion (${initialVersion})`
    );

    const testBlocked = '0xdead00000000000000000000000000000000dead';
    await evalInTab(
      cdp,
      sessionId,
      `(() => {
        const inputs = Array.from(document.querySelectorAll('input[placeholder*="0x"]'));
        const blockedInput = inputs[inputs.length - 1];
        if (!blockedInput) throw new Error('Blocked spender input not found');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(blockedInput, '${testBlocked}');
        blockedInput.dispatchEvent(new Event('input', { bubbles: true }));
        const form = blockedInput.closest('form');
        form.requestSubmit ? form.requestSubmit() : form.querySelector('button[type="submit"]').click();
      })()`
    );

    const bumped = await pollUntil(async () => {
      const v = await evalInTab(
        cdp,
        sessionId,
        `Number((document.body.innerText.match(/Policy version\\s*(\\d+)/i) || [])[1] || 0)`
      );
      return v > initialVersion ? v : null;
    });
    assert(
      bumped === initialVersion + 1,
      `policyVersion incremented (${initialVersion} -> ${bumped})`
    );
    console.log(
      `[PASS] 4/6 Allowlist persisted & bumped policyVersion (${initialVersion} -> ${bumped})`
    );

    // Reload tab and confirm persisted blocked spender survives reload
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Page.reload', {}, sessionId);
    const reloaded = await pollUntil(() =>
      evalInTab(
        cdp,
        sessionId,
        `Array.from(document.querySelectorAll('button')).some(b => /Allowlist/i.test(b.textContent || ''))`
      )
    );
    assert(reloaded, 'Page reloaded cleanly');
    await evalInTab(
      cdp,
      sessionId,
      `Array.from(document.querySelectorAll('button')).find(b => /Allowlist/i.test(b.textContent || ''))?.click()`
    );
    const persisted = await pollUntil(() =>
      evalInTab(
        cdp,
        sessionId,
        `document.body.innerText.toLowerCase().includes('${testBlocked}')`
      )
    );
    assert(
      persisted,
      'Blocked spender survived reload from chrome.storage.local'
    );
    console.log('[PASS] 5/6 Allowlist change survived page reload');

    // 6. Invalid handoffId fails closed without crashing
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
    assert(
      pageErrors.length === 0,
      `Zero uncaught page exceptions (got: ${pageErrors.join('; ')})`
    );
    console.log(
      '[PASS] 6/6 Invalid handoffId failed closed with 0 page errors'
    );
    console.log('\nAll 6 headless MV3 extension smoke checks passed.');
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
