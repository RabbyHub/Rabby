import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { TokenDetailPane } from '@/ui/terminal/pages/Assets/components/Holdings/TokenDetailPane';
import { account, token } from './deposit-adapter.js';
createRoot(document.querySelector('#root')).render(
  <MemoryRouter>
    <TokenDetailPane
      token={token}
      account={account}
      hiddenBalance={!!window.fixture.hidden}
    />
  </MemoryRouter>
);
