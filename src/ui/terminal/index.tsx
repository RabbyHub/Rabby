import React, { Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { ConfigProvider } from 'antd';
import { addResourceBundle, changeLanguage } from 'src/i18n';

import 'antd/dist/antd.css';
import '../style/tailwind.css';
import '../style/cssvars.css';
import '../style/cssvars-custom.css';
import '../style/antd-overwrite.css';
import '../style/index.css';
import './style/tokens.css';
import { initializeContactBookStore } from '../state/contactBook';
import { initializePreferenceStore } from '../state/preference';
import { initializeWalletStatusStore } from '../state/walletStatus';
import { wallet } from '../wallet';
import { App } from './App';
import { installToastEntries } from './feedback/toastEntry';
import { TerminalAntdProvider } from './style/AntdProvider';

// antd's static methods, such as the "Copied" toast, render outside the tree.
ConfigProvider.config({
  holderRender: (children) => (
    <TerminalAntdProvider>{children}</TerminalAntdProvider>
  ),
});
installToastEntries();

const logError = (step: string) => (error: unknown) => {
  console.error(`[terminal] ${step} failed`, error);
};

// The navigation needs nothing from the background, so the page renders at
// once. The parts that read the wallet appear when these stores have loaded;
// the wallet buffers the calls until the background is ready.
initializeWalletStatusStore().catch(logError('wallet status'));
initializePreferenceStore().catch(logError('preferences'));
initializeContactBookStore().catch(logError('contact book'));
wallet
  .getLocale()
  .then(async (locale: string) => {
    await addResourceBundle(locale);
    changeLanguage(locale);
  })
  .catch(logError('locale'));

const rootContainer = document.getElementById('root');

if (rootContainer) {
  createRoot(rootContainer).render(
    // Labels suspend until the English bundle has loaded (src/i18n.ts).
    <Suspense fallback={null}>
      <App />
    </Suspense>
  );
}
