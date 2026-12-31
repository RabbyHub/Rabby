# Offline Terminal component QA

Install the repository dependencies first. From the repository root run

```sh
npm ci --prefix scripts/terminal-qa --ignore-scripts
yarn test:terminal:qa
```

Set `CHROME_PATH` if Chrome or Chromium is outside the default locations. The runner launches a separate headless process, creates a fresh offline context for each case and closes it after the suite. It never attaches to a running browser. Screenshots under `scripts/terminal-qa/artifacts/` are ignored by Git. Viewport sizes refer to the detail pane, not the entire Terminal window.

The suite bundles the repository's TokenDetailPane, tabs, lazy Perps panel, funding logic, translations and Tailwind theme. The adapter supplies synthetic chain metadata, header formatters, quotes, validation responses, wallet calls and receipts. No browser extension, provider, real signer, user profile or network is required. A successful test covers UI behavior and request construction only. Run the separate MV3 smoke suite for extension signing infrastructure. Verify real bridge routes and exchange credit separately.

For another feature, supply a React entry, a test-only adapter and an icon export pattern to `run`. Use `scenario` for a fresh page and `capture` after UI assertions. Keep all wallet methods local to the fixture and never load wallet data from disk.
