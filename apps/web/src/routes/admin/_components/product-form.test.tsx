import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import { cleanup, render } from "@testing-library/react";

import { installJsdom } from "@/test/jsdom";

import { EMPTY_PRODUCT_FORM } from "../productos.helpers";
import { FulfillmentModeField } from "./product-form";

const noop = () => {
  // noop
};

describe("FulfillmentModeField", () => {
  beforeEach(() => {
    installJsdom();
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
