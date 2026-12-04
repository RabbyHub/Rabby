/* eslint "react-hooks/exhaustive-deps": ["error"] */
/* eslint-enable react-hooks/exhaustive-deps */
import React, { useEffect, useState } from 'react';
import { useMemoizedFn } from 'ahooks';
import { PageHeader } from 'ui/component';
import { cn } from '@/ui/utils/cn';
import styles from './SlidePanel.module.css';

/**
 * Slide timing for a panel that is mounted only while it is open: `show`
 * turns on 100ms after mount so the panel animates in, and `hideThen` slides
 * it out and runs `callback` (usually the parent's close, which unmounts the
 * panel) once the 500ms slide-out has finished.
 */
export const useSlideIn = () => {
  const [show, setShow] = useState(false);

  useEffect(() => {
    setTimeout(() => setShow(true), 100);
  }, []);

  const hideThen = useMemoizedFn((callback: () => void) => {
    setShow(false);
    setTimeout(() => callback(), 500);
  });

  return { show, hideThen };
};

export const SlidePanel = ({
  show,
  title,
  onBack,
  headerClassName,
  className,
  children,
}: {
  show: boolean;
  title?: React.ReactNode;
  onBack?: () => void;
  headerClassName?: string;
  className?: string;
  children?: React.ReactNode;
}) => (
  <div
    className={cn(
      styles.panel,
      'absolute left-0 top-0 w-full h-full p-20 rounded-t-[16px] bg-r-neutral-bg-1',
      'translate-x-full transition-transform duration-300 ease-[ease]',
      show && 'translate-x-0',
      className
    )}
  >
    {title && (
      <PageHeader
        forceShowBack
        onBack={onBack}
        className={cn('pt-0 mb-[28px]', headerClassName)}
      >
        {title}
      </PageHeader>
    )}
    {children}
  </div>
);
