import React, { Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import 'src/i18n';

import '../style/tailwind.css';
import '../style/cssvars.css';
import '../style/cssvars-custom.css';
import '../style/index.css';
import { WorkspaceApp } from './WorkspaceApp';

const rootContainer = document.getElementById('root');

if (rootContainer) {
  createRoot(rootContainer).render(
    // Labels suspend until the English bundle has loaded (src/i18n.ts).
    <Suspense fallback={null}>
      <WorkspaceApp />
    </Suspense>
  );
}
