import clsx from 'clsx';
import React, { useCallback, useSyncExternalStore } from 'react';
import { RcIconBackTopCC } from '@/ui/assets/desktop/profile';

const VISIBILITY_HEIGHT = 400;

/**
 * Fixed to the bottom of the viewport at its static horizontal position, and
 * shown once the container has scrolled VISIBILITY_HEIGHT down.
 */
export const BackTopButton = ({
  scrollContainerRef,
}: {
  scrollContainerRef: React.RefObject<HTMLElement | null>;
}) => {
  const subscribe = useCallback(
    (onScroll: () => void) => {
      const container = scrollContainerRef.current;
      container?.addEventListener('scroll', onScroll, { passive: true });
      return () => container?.removeEventListener('scroll', onScroll);
    },
    [scrollContainerRef]
  );
  const visible = useSyncExternalStore(
    subscribe,
    () => (scrollContainerRef.current?.scrollTop ?? 0) >= VISIBILITY_HEIGHT
  );

  return (
    <div
      className={clsx(
        'fixed bottom-[32px] z-[100] w-[40px] h-[40px] cursor-pointer',
        'transition-opacity duration-200',
        visible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      )}
      onClick={() =>
        scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
      }
    >
      <div
        className={clsx(
          'flex items-center justify-center w-[32px] h-[32px] rounded-full',
          'bg-rb-neutral-bg-1 dark:bg-rb-neutral-bg-4',
          'text-rb-neutral-foot'
        )}
        style={{
          boxShadow: '0 2px 8px 0 rgba(0, 0, 0, 0.12)',
        }}
      >
        <RcIconBackTopCC />
      </div>
    </div>
  );
};
