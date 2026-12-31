import { useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { fitPlace } from './dockPlace';
import type { DockPlace, DockSize } from './dockPlace';

/** Past this distance a press is a move, not a click. */
const DRAG_THRESHOLD = 4;

type Drag = {
  pointerId: number;
  x: number;
  y: number;
  /** The place when the press began. */
  from: DockPlace;
  moved: boolean;
};

/**
 * Moves something with the pointer, never past the window's edges. `handlers`
 * go on what is held; a press on a button inside it is left to that button.
 */
export const useDrag = ({
  place,
  size,
  viewport,
  onMoved,
}: {
  /** Where it is drawn while it is not being moved. */
  place: DockPlace;
  size: DockSize;
  viewport: DockSize;
  /** Called once, with the place it was left at. */
  onMoved: (place: DockPlace) => void;
}) => {
  const [dragPlace, setDragPlace] = useState<DockPlace | null>(null);
  const dragRef = useRef<Drag | null>(null);
  // Set when letting go of a drag, for the click that follows it.
  const skipClickRef = useRef(false);

  const placeAt = (drag: Drag, event: PointerEvent): DockPlace =>
    fitPlace(
      {
        right: Math.round(drag.from.right - (event.clientX - drag.x)),
        bottom: Math.round(drag.from.bottom - (event.clientY - drag.y)),
      },
      size,
      viewport
    );

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    const held = event.currentTarget;
    const button = (event.target as Element).closest('button');
    if (event.button !== 0 || (button && button !== held)) return;
    dragRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      from: place,
      moved: false,
    };
    skipClickRef.current = false;
    try {
      // The moves keep coming when the pointer leaves what is held.
      held.setPointerCapture(event.pointerId);
    } catch {
      // Without capture the drag ends where the pointer leaves it.
    }
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!drag.moved) {
      const distance = Math.hypot(
        event.clientX - drag.x,
        event.clientY - drag.y
      );
      if (distance < DRAG_THRESHOLD) return;
      drag.moved = true;
    }
    setDragPlace(placeAt(drag, event));
  };

  const onPointerEnd = (event: PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    dragRef.current = null;
    if (!drag.moved) return;
    skipClickRef.current = event.type === 'pointerup';
    // A cancelled press has no place of its own to go by.
    onMoved(
      event.type === 'pointerup' ? placeAt(drag, event) : dragPlace ?? place
    );
    setDragPlace(null);
  };

  return {
    place: dragPlace ?? place,
    dragging: dragPlace !== null,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
    },
    /** Whether a click only ends a drag. Asking forgets it. */
    endsDrag: () => {
      const skip = skipClickRef.current;
      skipClickRef.current = false;
      return skip;
    },
  };
};

export type DragHandlers = ReturnType<typeof useDrag>['handlers'];
