import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { JSDOM } from "jsdom";

import { EMPTY_PRODUCT_FORM } from "../productos.helpers";
import { FulfillmentModeField } from "./product-form";

const noop = () => {
  // noop
};

const assignDomGlobals = (window: Window) => {
  globalThis.window = window as typeof globalThis.window;
  globalThis.document = window.document;
  globalThis.navigator = window.navigator;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.Element = window.Element;
  globalThis.Node = window.Node;
  globalThis.Event = window.Event;
  globalThis.MouseEvent = window.MouseEvent;
  globalThis.KeyboardEvent = window.KeyboardEvent;
  globalThis.FocusEvent = window.FocusEvent;
  globalThis.getComputedStyle = window.getComputedStyle.bind(window);
  globalThis.matchMedia = window.matchMedia
    ? window.matchMedia.bind(window)
    : (query: string) =>
        ({
          matches: query === "(min-width: 768px)",
          media: query,
          onchange: null,
          addEventListener: noop,
          removeEventListener: noop,
          addListener: noop,
          removeListener: noop,
          dispatchEvent: () => false,
        }) as MediaQueryList;
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(cb, 0);
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
  globalThis.MutationObserver = window.MutationObserver;
};

describe("FulfillmentModeField", () => {
  beforeEach(() => {
    const dom = new JSDOM("<!doctype html><html><body></body></html>");
    assignDomGlobals(dom.window);
  });

  afterEach(() => {
    cleanup();
  });

  it("renders fulfillment mode controls for admin", () => {
    const view = render(
      <FulfillmentModeField
        onValueChange={noop}
        value={EMPTY_PRODUCT_FORM.fulfillmentMode}
      />
    );

    expect(view.getByText("Tipo de entrega")).toBeTruthy();
    expect(view.getByText("Requiere cocina")).toBeTruthy();
  });
});
