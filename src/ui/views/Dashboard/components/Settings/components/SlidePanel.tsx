import React from 'react';
import { cn } from '@/ui/utils/cn';

/**
 * A panel that slides in from the right over the settings list. Pair it with
 * useDelayedVisible: `visible` is the parent's open flag and `show` the
 * delayed flag that drives the slide.
 */
export const SlidePanel = ({
  visible,
  show,
  className,
  children,
}: {
  visible: boolean;
  show: boolean;
  className?: string;
  children?: React.ReactNode;
}) => (
  <div
    className={cn(
      // Hook for the <p> margin reset in ../style.less.
      'settings-slide-panel',
      'absolute left-0 top-0 w-full h-full p-20 rounded-t-[16px] bg-r-neutral-bg-1',
      'translate-x-full transition-transform duration-300 ease-[ease]',
      show && 'translate-x-0',
      className,
      !visible && 'hidden'
    )}
  >
    {children}
  </div>
);
