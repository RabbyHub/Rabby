import React, { createContext, useContext, useState } from 'react';
import { createPortal } from 'react-dom';

const SlotContext = createContext<HTMLElement | null>(null);
const SetSlotContext = createContext<(node: HTMLElement | null) => void>(
  () => undefined
);

/** Lets the open page put its own actions in the header. */
export const HeaderActionsProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <SetSlotContext.Provider value={setSlot}>
      <SlotContext.Provider value={slot}>{children}</SlotContext.Provider>
    </SetSlotContext.Provider>
  );
};

/** Where the header shows the open page's actions. */
export const HeaderActionsSlot = ({ className }: { className?: string }) => {
  const setSlot = useContext(SetSlotContext);
  return <div ref={setSlot} className={className} />;
};

/**
 * Renders its children in the header for as long as the page that renders it
 * is open. They stay in the page's React tree, so they see the page's
 * providers.
 */
export const HeaderActions = ({ children }: { children: React.ReactNode }) => {
  const slot = useContext(SlotContext);
  return slot ? createPortal(children, slot) : null;
};
