/**
 * When the mouse pointer shows (docs/design/controls.md, "The pointer").
 *
 * The desk's board has no mouse: there the pointer is hidden so that it never sits on the
 * island (R5). Before this module, the kiosk build hid it for good on any page that was not
 * opened with `?desktop`, even while a mouse moved over it: a kiosk build shown in an
 * ordinary window (a browser tab, an Edge `--app` window, a page the desktop app's
 * server serves without the flag) had no pointer at all. Now:
 *
 * - the desktop app (`?desktop`, or a page with pywebview's bridge) always shows it;
 * - the kiosk shows it while the mouse moves and for `POINTER_IDLE_S` after, and while a
 *   menu that takes clicks is open; it hides it again when the mouse rests;
 * - the other builds (the demo, `vite dev`) leave it to the browser.
 */

/** Seconds the kiosk keeps the pointer after the mouse last moved. */
export const POINTER_IDLE_S = 3;

export interface PointerState {
  /** The desk's build (`vite build --mode kiosk`). */
  kiosk: boolean;
  /** The desktop app's window: `?desktop`, or pywebview's bridge on the page. */
  desktop: boolean;
  /** A menu that takes clicks is open (the field guide, the mod menu, the help). */
  overlayOpen: boolean;
  /** Seconds since the mouse last moved over the page; `Infinity` before it ever did. */
  sinceMoveS: number;
}

/** The page's `cursor` style: `""` leaves the browser's own. */
export function pointerCursor(state: PointerState): "" | "none" | "default" {
  if (!state.kiosk || state.desktop) return "";
  if (state.overlayOpen || state.sinceMoveS < POINTER_IDLE_S) return "default";
  return "none";
}

/** Whether the page is the desktop app's window. */
export function isDesktopPage(params: URLSearchParams, win: { pywebview?: unknown }): boolean {
  return params.get("desktop") !== null || win.pywebview !== undefined;
}
