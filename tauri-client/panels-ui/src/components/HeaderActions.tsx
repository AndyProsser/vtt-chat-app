import { createContext, type ReactNode, useContext } from 'react';
import { createPortal } from 'react-dom';

/** Where a drop-down screen keeps its header buttons, beside its pop-out button (null in a window of its own). */
export const HeaderSlot = createContext<HTMLElement | null>(null);

/** Buttons for a screen's header: drawn in the drop-down's header line when there is one, else where they are written. */
export function HeaderActions({ children }: { children: ReactNode }) {
  const slot = useContext(HeaderSlot);
  return slot ? createPortal(children, slot) : <>{children}</>;
}
