import React, {
  Suspense,
  lazy,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { matchPath, useLocation, useNavigate } from 'react-router';
import { LANGS } from 'consts';
import {
  RcIconChevronRightCC,
  RcIconLanguageCC,
  RcIconSupportCC,
} from 'ui/assets/terminal';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { cn } from '@/ui/utils/cn';
import { LANGUAGE_PATH, PRIMARY_NAV } from '../routes';
import { DOCK_ENTRY_SIZE, layoutDock, useDockPlace } from './dockPlace';
import type { DockPlace } from './dockPlace';
import {
  clearSupportQueries,
  markSupportRead,
  subscribeSupportUpdates,
  supportUnreadQueryOptions,
} from './supportQueries';
import { useSupportDeviceId } from './supportSession';

// The conversation is loaded when it is first opened.
const SupportPanel = lazy(() => import('./SupportPanel'));

const UNREAD_POLL_MS = 60_000;
/** Past this distance a press on the entry is a move, not a click. */
const DRAG_THRESHOLD = 4;
const GAP = 8;
const MENU_WIDTH = 208;
/** Two 40px rows, 6px of padding and the border. */
const MENU_HEIGHT = 94;

type Viewport = { width: number; height: number };

type Drag = {
  pointerId: number;
  x: number;
  y: number;
  /** The entry's place when the press began. */
  from: DockPlace;
  moved: boolean;
};

const readViewport = (): Viewport => ({
  width: window.innerWidth,
  height: window.innerHeight,
});

/** The conversation: 400 wide, 60% of the window high (480 to 720). */
const panelSize = ({ width, height }: Viewport) => ({
  width: Math.min(400, width - 48),
  height: Math.min(Math.max(480, Math.min(height * 0.6, 720)), height - 48),
});

const rowClassName =
  'flex h-[40px] w-full cursor-pointer items-center gap-10 rounded-term-element border-0 bg-transparent px-10 text-left font-term text-term-body-14 font-medium text-term-title-1 outline-none hover:bg-term-card-bg-medium focus-visible:bg-term-card-bg-medium';

const Dock = () => {
  const { t, i18n } = useTranslation();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const deviceId = useSupportDeviceId();
  const { place, savePlace } = useDockPlace();
  const [viewport, setViewport] = useState(readViewport);
  const [chatOpen, setChatOpen] = useState(false);
  // Counts the openings of the conversation. Once opened it stays mounted,
  // so closing it, or visiting a page without the entry, keeps its draft and
  // a message that is still being sent.
  const [chatOpenings, setChatOpenings] = useState(0);
  // The menu belongs to the page it was opened on: another page closes it.
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const [dragPlace, setDragPlace] = useState<DockPlace | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const entryRef = useRef<HTMLButtonElement>(null);
  const dragRef = useRef<Drag | null>(null);
  // Set when letting go of a drag, for the click that follows it.
  const skipClickRef = useRef(false);
  // Set on closing, so that the focus goes back to the entry.
  const refocusRef = useRef(false);
  const menuId = useId();

  const section = PRIMARY_NAV.find(
    (item) =>
      item.supportDock && matchPath({ path: item.path, end: false }, pathname)
  );
  const view = !section
    ? 'hidden'
    : chatOpen
    ? 'chat'
    : menuPath === pathname
    ? 'menu'
    : 'closed';

  // Asked only once a conversation exists, and only while its entry shows.
  const { data: hasUnread = false } = useQuery({
    ...supportUnreadQueryOptions(deviceId),
    enabled: Boolean(deviceId) && (view === 'closed' || view === 'menu'),
    refetchInterval: UNREAD_POLL_MS,
    select: (count) => count > 0,
  });

  useEffect(() => subscribeSupportUpdates(queryClient), [queryClient]);

  useEffect(() => {
    const onResize = () => setViewport(readViewport());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // The dock unmounts when the wallet locks: what was loaded of the
  // conversation leaves memory with it.
  useEffect(() => () => clearSupportQueries(queryClient), [queryClient]);

  useEffect(() => {
    if (view !== 'menu' && view !== 'chat') return;
    const onPointerDown = (event: PointerEvent) => {
      // A press elsewhere closes the menu. The conversation stays open: the
      // page behind it is still in use.
      if (!rootRef.current?.contains(event.target as Node)) setMenuPath(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.isComposing ||
        !rootRef.current?.contains(document.activeElement)
      ) {
        return;
      }
      refocusRef.current = true;
      setMenuPath(null);
      setChatOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [view]);

  // The entry is not drawn while the conversation is open, so the focus can
  // only go back to it once the conversation has closed.
  useEffect(() => {
    if (view !== 'chat' && refocusRef.current) {
      refocusRef.current = false;
      entryRef.current?.focus();
    }
  }, [view]);

  const openChat = () => {
    setMenuPath(null);
    setChatOpen(true);
    setChatOpenings((count) => count + 1);
    // Opening reads the conversation: the dot goes without the next poll.
    if (deviceId) markSupportRead(queryClient, deviceId);
  };

  const closeChat = () => {
    refocusRef.current = true;
    setChatOpen(false);
  };

  const onPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    dragRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      from: {
        right: window.innerWidth - rect.right,
        bottom: window.innerHeight - rect.bottom,
      },
      moved: false,
    };
    skipClickRef.current = false;
    try {
      // The moves keep coming when the pointer leaves the entry.
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Without capture the drag ends where the pointer leaves the entry.
    }
  };

  const onPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      drag.moved = true;
      setMenuPath(null);
    }
    setDragPlace({
      right: drag.from.right - dx,
      bottom: drag.from.bottom - dy,
    });
  };

  const onPointerEnd = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    dragRef.current = null;
    if (!drag.moved) return;
    skipClickRef.current = event.type === 'pointerup';
    // What is kept is where the entry ended up inside the window, not how
    // far the pointer went.
    const rect = event.currentTarget.getBoundingClientRect();
    savePlace({
      right: Math.round(window.innerWidth - rect.right),
      bottom: Math.round(window.innerHeight - rect.bottom),
    });
    setDragPlace(null);
  };

  const panel = panelSize(viewport);
  const { x, y, atLeft, atTop } = layoutDock({
    place: dragPlace ?? place,
    viewport,
    open:
      view === 'chat'
        ? panel
        : view === 'menu'
        ? { width: MENU_WIDTH, height: MENU_HEIGHT + GAP + DOCK_ENTRY_SIZE }
        : null,
  });
  const entryLabel = t('page.terminal.support.entry');

  return (
    <div
      ref={rootRef}
      style={
        {
          '--dock-x': `${x}px`,
          '--dock-y': `${y}px`,
          '--dock-panel-w': `${panel.width}px`,
          '--dock-panel-h': `${panel.height}px`,
        } as React.CSSProperties
      }
      className={cn(
        'fixed z-[60] gap-8 font-term',
        view === 'hidden' ? 'hidden' : 'flex',
        atLeft ? 'left-(--dock-x) items-start' : 'right-(--dock-x) items-end',
        atTop ? 'top-(--dock-y) flex-col-reverse' : 'bottom-(--dock-y) flex-col'
      )}
    >
      {chatOpenings > 0 && (
        <Suspense fallback={null}>
          <SupportPanel
            open={view === 'chat'}
            focusKey={chatOpenings}
            pageId={section?.path.slice(1)}
            pageLabel={section && t(section.labelKey)}
            onClose={closeChat}
          />
        </Suspense>
      )}

      {view === 'menu' && (
        <div
          id={menuId}
          role="group"
          aria-label={entryLabel}
          className="w-[208px] rounded-term-card border border-solid border-term-line-card-sm bg-term-bg-1 p-6"
        >
          <button type="button" className={rowClassName} onClick={openChat}>
            <RcIconSupportCC className="h-[18px] w-[18px] shrink-0" />
            <span className="min-w-0 flex-1 truncate">
              {t('page.terminal.support.talk')}
            </span>
          </button>
          {/* The same setting as the More page's language list. */}
          <button
            type="button"
            className={rowClassName}
            onClick={() => navigate(LANGUAGE_PATH)}
          >
            <RcIconLanguageCC className="h-[18px] w-[18px] shrink-0" />
            <span className="min-w-0 flex-1 truncate">
              {t('page.terminal.more.language')}
            </span>
            <span className="text-term-caption-2 font-normal text-term-text-foot">
              {LANGS.find(({ code }) => code === i18n.language)?.name}
            </span>
            <RcIconChevronRightCC className="h-[14px] w-[14px] shrink-0 text-term-text-foot" />
          </button>
        </div>
      )}

      {view !== 'chat' && (
        <button
          ref={entryRef}
          type="button"
          aria-label={
            hasUnread
              ? `${entryLabel}: ${t('page.terminal.support.newReply')}`
              : entryLabel
          }
          aria-expanded={view === 'menu'}
          aria-controls={view === 'menu' ? menuId : undefined}
          title={t('page.terminal.support.dragHint')}
          className={cn(
            'relative grid h-[40px] w-[40px] touch-none place-items-center rounded-term-card border border-solid border-term-line-card-sm bg-term-bg-1 p-0 text-term-text-foot outline-none select-none hover:border-term-brand-disable hover:text-term-title-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-term-brand-default aria-expanded:border-term-brand-disable aria-expanded:text-term-title-1',
            dragPlace ? 'cursor-grabbing' : 'cursor-pointer'
          )}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onClick={() => {
            if (skipClickRef.current) {
              skipClickRef.current = false;
              return;
            }
            setMenuPath(view === 'menu' ? null : pathname);
          }}
        >
          <RcIconSupportCC className="h-[20px] w-[20px]" />
          {hasUnread && (
            <span
              aria-hidden="true"
              className="absolute -top-[3px] -right-[3px] h-[8px] w-[8px] rounded-full bg-term-brand-default"
            />
          )}
        </button>
      )}
    </div>
  );
};

/**
 * The quick entry at the window's corner, on the sections that ask for it
 * (`supportDock` in routes.ts), with what it opens: a menu, and from the menu
 * the conversation with the team.
 *
 * - The entry can be dragged anywhere and stays where it was left. The menu
 *   and the conversation open away from the nearest corner.
 * - The conversation is not modal: the page behind it stays in use.
 * - Locking the wallet is a session boundary. The entry goes, and with it the
 *   conversation, its draft and what was loaded of it.
 */
export const SupportDock = () => {
  const unlocked = useWalletStatusStore(
    (s) => s.isInitialized && s.isBooted && s.isUnlocked
  );
  return unlocked ? <Dock /> : null;
};
