import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Slider, SliderSingleProps } from 'antd';
import { cn } from '@/ui/utils/cn';
import styles from './TerminalPerpsSlider.module.css';

export const TerminalPerpsSlider: React.FC<
  SliderSingleProps & { showTooltip?: boolean }
> = ({ showTooltip = false, ...sliderProps }) => {
  const { onChangeComplete, onChange, tooltip, className } = sliderProps;
  const [hovered, setHovered] = useState(false);
  const [dragging, setDragging] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const lastMousePos = useRef({ x: 0, y: 0 });

  const tooltipVisible = showTooltip ? hovered || dragging : false;

  const handleChangeComplete = useCallback(
    (value: number) => {
      setDragging(false);
      const el = wrapperRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        const isInside =
          lastMousePos.current.x >= rect.left &&
          lastMousePos.current.x <= rect.right &&
          lastMousePos.current.y >= rect.top &&
          lastMousePos.current.y <= rect.bottom;
        if (!isInside) {
          setHovered(false);
        }
      }
      onChangeComplete?.(value);
    },
    [onChangeComplete]
  );

  useEffect(() => {
    if (!dragging) return;
    document.body.style.userSelect = 'none';
    const onMouseMove = (e: MouseEvent) => {
      lastMousePos.current = { x: e.clientX, y: e.clientY };
    };
    const onMouseUp = () => {
      setDragging(false);
    };
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
    window.addEventListener('blur', onMouseUp);
    return () => {
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('blur', onMouseUp);
    };
  }, [dragging]);

  useEffect(() => {
    return () => {
      document.body.style.userSelect = '';
    };
  }, []);

  return (
    <div
      ref={wrapperRef}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        if (!dragging) setHovered(false);
      }}
      onMouseDown={(e) => {
        if (e.button !== 0) return;
        document.body.style.userSelect = 'none';
        setDragging(true);
      }}
      onMouseMove={(e) => {
        lastMousePos.current = { x: e.clientX, y: e.clientY };
      }}
    >
      <Slider
        {...sliderProps}
        className={cn(styles.slider, className)}
        classNames={{
          rail: styles.rail,
          track: styles.track,
          handle: styles.handle,
        }}
        tooltip={
          showTooltip
            ? {
                ...tooltip,
                open: tooltipVisible,
                rootClassName: cn(styles.tip, tooltip?.rootClassName),
              }
            : { open: false }
        }
        onChangeComplete={handleChangeComplete}
        onChange={(value) => {
          setDragging(true);
          onChange?.(value);
        }}
      />
      {dragging &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[9999] cursor-pointer select-none" />,
          document.body
        )}
    </div>
  );
};
