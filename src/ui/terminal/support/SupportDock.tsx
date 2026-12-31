import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import { RcIconChatCC } from 'ui/assets/terminal';
import { useCurrentAccount } from '@/ui/hooks/backgroundState/useAccount';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { useRabbyDispatch } from '@/ui/store';
import { cn } from '@/ui/utils/cn';
import { useSyncCurrentAccount } from '@/ui/utils/withAccountChange';
import { clearHints, forgetPastHints } from '../feedback/hintLog';
import { isSigningRequest } from '../routes';
import {
  DEFAULT_ENTRY_PLACE,
  DOCK_ENTRY_SIZE,
  ENTRY_PLACE_KEY,
  PANEL_PLACE_KEY,
  fitPlace,
  foldToEntry,
  panelSize,
  placeByEntry,
  useSavedPlace,
} from './dockPlace';
import type { DockSize } from './dockPlace';
import { pageAt, pageIdOf } from './pages';
import { resetSupportDelivery } from './supportDelivery';
import {
  clearSupportQueries,
  subscribeSupportUpdates,
  supportDeskQueryOptions,
} from './supportQueries';
import { isLiveDeskSession, useSupportSessions } from './supportSessions';
import {
  openSupportEntry,
  resetSupport,
  useSupportStore,
} from './supportStore';
import { useDrag } from './useDrag';

// The conversation is loaded when it is first opened.
const SupportPanel = lazy(() => import('./SupportPanel'));

const DESK_POLL_SHOWN_MS = 5_000;
const DESK_POLL_MS = 60_000;

const readViewport = (): DockSize => ({
  width: window.innerWidth,
  height: window.innerHeight,
});

/**
 * Reads what the team says in a session it took over, for as long as the
 * session lasts: often while it is shown, and now and then otherwise, for
 * the dot on the entry. What is read goes into the session (see
 * `syncSupportDesk`).
 */
const DeskSync = ({
  sessionId,
  shown,
}: {
  sessionId: string;
  shown: boolean;
}) => {
  useQuery({
    ...supportDeskQueryOptions(sessionId),
    // The browser pauses this while the tab is hidden.
    refetchInterval: shown ? DESK_POLL_SHOWN_MS : DESK_POLL_MS,
  });
  return null;
};

const Dock = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const queryClient = useQueryClient();
  const dispatch = useRabbyDispatch();
  const sessions = useSupportSessions();
  const { open, openings, sessionId } = useSupportStore();
  const address = useCurrentAccount()?.address;
  const [viewport, setViewport] = useState(readViewport);
  const [entryPlace, saveEntryPlace] = useSavedPlace(ENTRY_PLACE_KEY);
  const [panelPlace, savePanelPlace] = useSavedPlace(PANEL_PLACE_KEY);
  const entryRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);
  const lastAddressRef = useRef(address);

  const entry = useDrag({
    place: fitPlace(
      entryPlace ?? DEFAULT_ENTRY_PLACE,
      DOCK_ENTRY_SIZE,
      viewport
    ),
    size: DOCK_ENTRY_SIZE,
    viewport,
    onMoved: saveEntryPlace,
  });
  const size = panelSize(viewport);
  const panel = useDrag({
    place: panelPlace
      ? fitPlace(panelPlace, size, viewport)
      : placeByEntry(entry.place, size, viewport),
    size,
    viewport,
    onMoved: savePanelPlace,
  });
  const fold = foldToEntry(entry.place, panel.place, size);

  const page = pageAt(location.pathname);
  // A signing request has a conversation of its own beside it.
  const entryShown = !open && !isSigningRequest(location);

  // Some session has something the user has not read. It is heard as it
  // comes (see ./supportDelivery), as the dot is seen.
  const hasUnread = sessions.some(({ unread }) => unread > 0);
  // Only a session the team is in is read from a service.
  const withTeam = sessions.filter(isLiveDeskSession);

  // Not every page has the address switcher, which reads the account too.
  useSyncCurrentAccount();
  useEffect(() => {
    dispatch.account.getCurrentAccountAsync();
  }, [dispatch.account]);

  // What the pages said to one account is not offered to the next.
  useEffect(() => {
    if (lastAddressRef.current && lastAddressRef.current !== address) {
      forgetPastHints();
    }
    lastAddressRef.current = address;
  }, [address]);

  useEffect(() => subscribeSupportUpdates(queryClient), [queryClient]);

  useEffect(() => {
    const onResize = () => setViewport(readViewport());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // The dock unmounts when the wallet locks: what was loaded for the
  // conversation leaves memory with it, and what is still on its way is
  // dropped when it comes.
  useEffect(
    () => () => {
      clearSupportQueries(queryClient);
      resetSupportDelivery();
      resetSupport();
      clearHints();
    },
    [queryClient]
  );

  // The entry is not drawn while the conversation is open, so the focus can
  // only go back to it once the conversation has closed.
  useEffect(() => {
    if (wasOpenRef.current && !open) entryRef.current?.focus();
    wasOpenRef.current = open;
  }, [open]);

  const label = t('page.terminal.support.talk');

  return (
    <div
      style={
        {
          '--dock-x': `${entry.place.right}px`,
          '--dock-y': `${entry.place.bottom}px`,
          '--dock-panel-x': `${panel.place.right}px`,
          '--dock-panel-y': `${panel.place.bottom}px`,
          '--dock-panel-w': `${size.width}px`,
          '--dock-panel-h': `${size.height}px`,
          '--dock-fold-scale': fold.scale,
          '--dock-fold-origin': `${fold.x}px ${fold.y}px`,
        } as React.CSSProperties
      }
    >
      {withTeam.map(({ id }) => (
        <DeskSync key={id} sessionId={id} shown={open && id === sessionId} />
      ))}

      {openings > 0 && (
        <Suspense fallback={null}>
          <SupportPanel
            pageId={page ? pageIdOf(page) : ''}
            address={address}
            dragHandlers={panel.handlers}
          />
        </Suspense>
      )}

      {entryShown && (
        <button
          ref={entryRef}
          type="button"
          aria-label={
            hasUnread
              ? `${label}: ${t('page.terminal.support.newReply')}`
              : label
          }
          aria-haspopup="dialog"
          title={`${label} · ${t('page.terminal.support.dragHint')}`}
          className={cn(
            // It comes up as the conversation, folding into it, arrives.
            'fixed right-(--dock-x) bottom-(--dock-y) z-[60] grid h-[44px] w-[44px] touch-none place-items-center rounded-term-card border-0 bg-term-brand-default p-0 text-term-title-1 outline-none transition-[scale,opacity] delay-100 duration-150 ease-out select-none hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-term-brand-default motion-reduce:transition-none starting:scale-50 starting:opacity-0',
            entry.dragging ? 'cursor-grabbing' : 'cursor-pointer'
          )}
          {...entry.handlers}
          onClick={() => {
            if (!entry.endsDrag()) openSupportEntry();
          }}
        >
          <RcIconChatCC className="h-24 w-24" />
          {hasUnread && (
            <span
              aria-hidden="true"
              className="absolute -top-4 -right-4 h-12 w-12 rounded-full border-2 border-solid border-term-bg-1 bg-term-red-default"
            />
          )}
        </button>
      )}
    </div>
  );
};

/**
 * The quick entry at the window's corner, on every page, which opens the
 * conversation with the team.
 *
 * - The entry and the conversation can each be dragged anywhere in the window
 *   and stay where they were left. Until it is moved, the conversation opens
 *   over the entry.
 * - The conversation opens out of the entry and closes into it, as a window
 *   does with its icon: scaled as a whole towards where the entry stands
 *   (see foldToEntry). The entry is not drawn while the conversation is open.
 * - The conversation is not modal: the page behind it stays in use.
 * - A page can open it too, from an error or a notice (see ../feedback):
 *   that is a new session. The entry leads to where the user left off (see
 *   `entryTarget`), and shows a dot while a session has something unread.
 * - Locking the wallet is a session boundary. The entry goes, and with it the
 *   conversation, its draft, the pictures and what was on its way. The
 *   sessions themselves are kept on this device (see ./supportSessions).
 */
export const SupportDock = () => {
  const unlocked = useWalletStatusStore(
    (s) => s.isInitialized && s.isBooted && s.isUnlocked
  );
  return unlocked ? <Dock /> : null;
};
