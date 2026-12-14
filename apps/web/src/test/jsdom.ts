import { JSDOM } from "jsdom";

const noop = () => {
  // noop
};

const fallbackMatchMedia = (query: string): MediaQueryList =>
  ({
    addEventListener: noop,
    // oxlint-disable-next-line typescript/no-deprecated -- next-themes and sonner still call it
    addListener: noop,
    dispatchEvent: () => false,
    matches: false,
    media: query,
    onchange: null,
    removeEventListener: noop,
    // oxlint-disable-next-line typescript/no-deprecated -- next-themes and sonner still call it
    removeListener: noop,
  }) as MediaQueryList;

export const installJsdom = (
  html = "<!doctype html><html><body></body></html>",
  /** Give the document a real origin; localStorage needs one */
  url?: string
): JSDOM => {
  const dom = new JSDOM(html, url ? { url } : undefined);
  const { window } = dom;
  const pointerEvent = window.PointerEvent ?? window.MouseEvent;

  globalThis.window = window as unknown as typeof globalThis.window;
  globalThis.document = window.document;
  globalThis.navigator = window.navigator;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.HTMLInputElement = window.HTMLInputElement;
  globalThis.Element = window.Element;
  globalThis.Node = window.Node;
  globalThis.Event = window.Event;
  globalThis.MouseEvent = window.MouseEvent;
  globalThis.PointerEvent = pointerEvent;
  globalThis.KeyboardEvent = window.KeyboardEvent;
  globalThis.FocusEvent = window.FocusEvent;
  globalThis.getComputedStyle = window.getComputedStyle.bind(window);
  globalThis.matchMedia = window.matchMedia
    ? window.matchMedia.bind(window)
    : fallbackMatchMedia;
  globalThis.requestAnimationFrame = (callback: FrameRequestCallback) =>
    setTimeout(callback, 0);
  globalThis.cancelAnimationFrame = (id: number) => {
    clearTimeout(id);
  };
  globalThis.MutationObserver = window.MutationObserver;
  // Router scroll restoration calls the global scrollTo, which jsdom lacks.
  globalThis.scrollTo = noop;

  return dom;
};
