import { afterEach, describe, expect, it, spyOn } from "bun:test";

import { cleanup, fireEvent, render } from "@testing-library/react";

import { installJsdom } from "@/test/jsdom";

installJsdom();

// Import the sheet only after jsdom is installed; imported earlier, its portal never mounts.
const { Sheet, SheetContent, SheetTitle, SheetTrigger } =
  await import("@alina/ui/components/sheet");

afterEach(() => {
  cleanup();
});

const BASE_UI_PREFIX = "Base UI:";

const baseUiMessages = (calls: unknown[][]) =>
  calls
    .flat()
    .filter(
      (arg): arg is string =>
        typeof arg === "string" && arg.startsWith(BASE_UI_PREFIX)
    );

describe("Sheet", () => {
  it("opens a side panel without logging a Base UI error", async () => {
    const consoleError = spyOn(console, "error").mockImplementation(() => {
      // Captured and asserted below.
    });

    try {
      const view = render(
        <Sheet>
          <SheetTrigger>Abrir menú</SheetTrigger>
          <SheetContent side="left">
            <SheetTitle>Menú</SheetTitle>
          </SheetContent>
        </Sheet>
      );

      fireEvent.click(view.getByText("Abrir menú"));

      expect(await view.findByRole("dialog")).toBeTruthy();
      expect(view.getByText("Menú")).toBeTruthy();
      expect(baseUiMessages(consoleError.mock.calls)).toEqual([]);
    } finally {
      consoleError.mockRestore();
    }
  });
});
