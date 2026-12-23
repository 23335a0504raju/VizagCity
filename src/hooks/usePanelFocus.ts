import { useEffect, type RefObject } from 'react';

/** What had the focus before the first panel opened; shared, since one panel often opens from inside another. */
let opener: HTMLElement | null = null;

const usable = (el: HTMLElement | null): el is HTMLElement => !!el?.isConnected && !el.closest('[inert]') && el.checkVisibility({ visibilityProperty: true });

/**
 * Keyboard focus for a panel (mark it `data-panel` and `tabIndex={-1}`): moves into it when it opens, so Tab goes on
 * from there. When it closes, the focus goes back to where it was: the panel underneath, or whatever opened the first.
 */
export function usePanelFocus(ref: RefObject<HTMLElement | null>, open: boolean) {
  useEffect(() => {
    const panel = ref.current;
    if (!open || !panel) return;
    const active = document.activeElement;
    const before = active instanceof HTMLElement && active !== document.body ? active : null;
    if (before && !before.closest('[data-panel]')) opener = before;
    // A sheet sliding in is still hidden, and can't take the focus, for its first frame or two.
    let raf = 0;
    let tries = 0;
    const enter = () => {
      panel.focus({ preventScroll: true });
      if (!panel.contains(document.activeElement) && tries++ < 10) raf = requestAnimationFrame(enter);
    };
    enter();
    return () => {
      cancelAnimationFrame(raf);
      const now = document.activeElement;
      // Only if the focus went down with the panel: never pull it away from somewhere else.
      if (now && now !== document.body && !panel.contains(now)) return;
      const back = usable(before) ? before : opener;
      // Focusing a text field on a phone would raise the keyboard.
      if (!usable(back) || (back.matches('input') && window.matchMedia('(pointer: coarse)').matches)) return;
      back.focus({ preventScroll: true });
    };
  }, [ref, open]);
}
