import { describe, expect, it } from "vitest";
import { POINTER_IDLE_S, isDesktopPage, pointerCursor } from "../../src/controls/pointer";

const kiosk = { kiosk: true, desktop: false, overlayOpen: false, sinceMoveS: Infinity };

describe("pointerCursor", () => {
  it("hides the pointer on the desk's board, where no mouse ever moved", () => {
    expect(pointerCursor(kiosk)).toBe("none");
  });

  // The bug (phase 7): the kiosk build hid the pointer for good outside `?desktop`, so a
  // mouse moving over a kiosk page in an ordinary window showed nothing at all.
  it("shows the pointer on a kiosk page while the mouse moves, and hides it once it rests", () => {
    expect(pointerCursor({ ...kiosk, sinceMoveS: 0 })).toBe("default");
    expect(pointerCursor({ ...kiosk, sinceMoveS: POINTER_IDLE_S - 0.1 })).toBe("default");
    expect(pointerCursor({ ...kiosk, sinceMoveS: POINTER_IDLE_S })).toBe("none");
  });

  it("shows it while a menu that takes clicks is open", () => {
    expect(pointerCursor({ ...kiosk, overlayOpen: true })).toBe("default");
  });

  it("never touches it in the desktop app, nor outside the kiosk build", () => {
    expect(pointerCursor({ ...kiosk, desktop: true })).toBe("");
    expect(pointerCursor({ ...kiosk, kiosk: false })).toBe("");
  });
});

describe("isDesktopPage", () => {
  it("is the desktop app with `?desktop` or with pywebview's bridge", () => {
    expect(isDesktopPage(new URLSearchParams("desktop=1&fast=1"), {})).toBe(true);
    expect(isDesktopPage(new URLSearchParams(""), { pywebview: {} })).toBe(true);
    expect(isDesktopPage(new URLSearchParams("fast=1"), {})).toBe(false);
  });
});
