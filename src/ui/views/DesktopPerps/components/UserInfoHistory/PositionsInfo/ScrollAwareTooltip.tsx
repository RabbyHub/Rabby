import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Tooltip } from 'antd';
import { TooltipProps, TooltipRef } from 'antd/es/tooltip';

function getScrollParents(el: HTMLElement): (HTMLElement | Window)[] {
  const parents: (HTMLElement | Window)[] = [];
  let current = el.parentElement;

  while (current) {
    const { overflow, overflowX, overflowY } = getComputedStyle(current);
    if (/(auto|scroll|overlay)/.test(overflow + overflowY + overflowX)) {
      parents.push(current);
    }
    current = current.parentElement;
  }

  parents.push(window);
  return parents;
}

function isElementInScrollParents(
  el: HTMLElement,
  parents: (HTMLElement | Window)[]
): boolean {
  const rect = el.getBoundingClientRect();
  for (const parent of parents) {
    if (parent === window) continue;
    const parentRect = (parent as HTMLElement).getBoundingClientRect();
    if (
      rect.right < parentRect.left ||
      rect.left > parentRect.right ||
      rect.bottom < parentRect.top ||
      rect.top > parentRect.bottom
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Wrapper around antd Tooltip that:
 * 1. Calls forceAlign() on ancestor scroll / resize
 * 2. Hides the tooltip when the anchor is scrolled out of any scroll container (horizontal or vertical)
 * 3. Re-checks on parent container resize
 */
export const ScrollAwareTooltip = React.forwardRef<
  TooltipRef,
  TooltipProps & { extraTip?: never }
>(function ScrollAwareTooltip({ children, open: visible, ...restProps }, ref) {
  const tooltipRef = useRef<TooltipRef | null>(null);
  const setTooltipRef = useCallback(
    (node: TooltipRef | null) => {
      tooltipRef.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    },
    [ref]
  );
  const rafRef = useRef(0);
  const domRef = useRef<HTMLElement | null>(null);
  const scrollParentsRef = useRef<(HTMLElement | Window)[]>([]);
  const [isAnchorInView, setIsAnchorInView] = useState(true);

  const checkVisibility = useCallback(() => {
    const dom = domRef.current;
    if (!dom) return;

    const inView = isElementInScrollParents(dom, scrollParentsRef.current);
    setIsAnchorInView(inView);

    if (inView) {
      tooltipRef.current?.forceAlign();
    }
  }, []);

  const handleScrollOrResize = useCallback(() => {
    if (rafRef.current) return;

    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      checkVisibility();
    });
  }, [checkVisibility]);

  useEffect(() => {
    const dom = tooltipRef.current?.nativeElement;
    if (!dom) return;

    domRef.current = dom;
    const scrollParents = getScrollParents(dom);
    scrollParentsRef.current = scrollParents;

    // Initial visibility check
    const initialInView = isElementInScrollParents(dom, scrollParents);
    setIsAnchorInView(initialInView);

    for (const parent of scrollParents) {
      parent.addEventListener('scroll', handleScrollOrResize, {
        passive: true,
      });
    }

    const elementParents = scrollParents.filter(
      (p) => p !== window
    ) as HTMLElement[];

    const resizeObserver = new ResizeObserver(() => {
      handleScrollOrResize();
    });
    for (const parent of elementParents) {
      resizeObserver.observe(parent);
    }

    return () => {
      for (const parent of scrollParents) {
        parent.removeEventListener('scroll', handleScrollOrResize);
      }
      resizeObserver.disconnect();
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      domRef.current = null;
      scrollParentsRef.current = [];
    };
  }, [handleScrollOrResize]);

  const finalVisible =
    visible !== undefined
      ? visible && isAnchorInView
      : isAnchorInView
        ? undefined
        : false;

  return (
    <Tooltip {...restProps} open={finalVisible} ref={setTooltipRef}>
      {children}
    </Tooltip>
  );
});
