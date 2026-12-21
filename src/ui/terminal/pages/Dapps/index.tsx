import React, { useState } from 'react';
import { Navigate, useMatch, useNavigate } from 'react-router';
import { cn } from '@/ui/utils/cn';
import { findDapp } from './catalog';
import {
  COLLAPSE_BUTTON_ID,
  DAPPS_PATH,
  DappDirectory,
  dappLinkId,
} from './DappDirectory';
import { useDappLogos } from './DappLogo';
import { DappViewer } from './DappViewer';

/**
 * The Websites page, as in the prototype: a directory of websites on the
 * left, and on the right the open site in a sandboxed frame, with its Guard
 * Mode facts. The open site is in the path (`/dapps/aave`), so it
 * survives a reload and has a link of its own.
 *
 * The page fills the window's height, at least 520px; the list and the
 * frame scroll inside it. Its flex basis is 0px, not flex-1's 0%: the page
 * area's height is only a minimum, and against it a percentage counts as the
 * content's height, which would let the list stretch the page.
 */
const DappsPage = () => {
  const navigate = useNavigate();
  // `end: false` also matches the paths under a site's, as the route does.
  const match = useMatch({ path: `${DAPPS_PATH}/:siteId`, end: false });
  const siteId = match?.params.siteId;
  const dapp = findDapp(siteId);
  const [listOpen, setListOpen] = useState(true);
  const logos = useDappLogos();

  if (siteId && !dapp) {
    return <Navigate to={DAPPS_PATH} replace />;
  }

  const closeSite = () => {
    const closedId = dapp?.id;
    navigate(DAPPS_PATH);
    // Focus goes back to where the site was opened from: its row, or the
    // button that opens a collapsed list.
    requestAnimationFrame(() => {
      const target =
        (closedId && document.getElementById(dappLinkId(closedId))) ||
        document.getElementById(COLLAPSE_BUTTON_ID);
      target?.focus({ preventScroll: true });
    });
  };

  return (
    <div
      className={cn(
        'grid min-h-[520px] flex-[1_1_0px] grid-rows-[minmax(0,1fr)] gap-20',
        listOpen
          ? 'grid-cols-[clamp(214px,22%,286px)_minmax(0,1fr)]'
          : 'grid-cols-[62px_minmax(0,1fr)]'
      )}
    >
      <DappDirectory
        open={listOpen}
        onToggle={() => setListOpen((open) => !open)}
        activeId={dapp?.id}
        logos={logos}
      />
      <DappViewer dapp={dapp} logos={logos} onClose={closeSite} />
    </div>
  );
};

export default DappsPage;
