import { describe, expect, it } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { PriceHistoryEntries } from "./price-history";

describe("catalog price history", () => {
  it("shows recorded product and option changes with their audit evidence", () => {
    const html = renderToStaticMarkup(
      <PriceHistoryEntries
        entries={[
          {
            id: "first",
            modifierId: null,
            subjectName: "Café",
            previousAmount: 100,
            newAmount: 150,
            currency: "USD",
            actorId: "admin-1",
            reason: "Nuevo menú",
            effectiveAt: new Date("2026-09-10T12:00:00Z"),
            recordedAt: new Date("2026-09-10T12:01:00Z"),
          },
          {
            id: "second",
            modifierId: "option",
            subjectName: "Grande",
            previousAmount: 0,
            newAmount: 50,
            currency: "USD",
            actorId: "admin-2",
            reason: null,
            effectiveAt: "2026-09-10T12:02:00Z",
            recordedAt: "2026-09-10T12:03:00Z",
          },
        ]}
      />
    );
    for (const text of [
      "Café",
      "Producto",
      "Grande",
      "Opción",
      "1.00",
      "1.50",
      "0.00",
      "0.50",
      "USD",
      "admin-1",
      "admin-2",
      "Nuevo menú",
      "Sin motivo registrado",
      "Vigente desde",
      "Registrado el",
      "2026-09-10T12:01:00.000Z",
    ]) {
      expect(html).toContain(text);
    }
  });

  it("does not invent an initial price when no history exists", () => {
    const html = renderToStaticMarkup(<PriceHistoryEntries entries={[]} />);
    expect(html).toContain("No hay precios registrados");
    expect(html).not.toContain("USD");
  });
  it.each([null, "admin-1"])(
    "shows a known baseline without inventing an old price (actor %s)",
    (actorId) => {
      const html = renderToStaticMarkup(
        <PriceHistoryEntries
          entries={[
            {
              id: "baseline",
              modifierId: null,
              subjectName: "Café",
              previousAmount: null,
              newAmount: 150,
              currency: "USD",
              actorId,
              reason: null,
              effectiveAt: "2026-09-10T12:00:00Z",
              recordedAt: "2026-09-10T12:00:00Z",
            },
          ]}
        />
      );
      expect(html).toContain("Precio inicial registrado");
      expect(html).toContain("1.50");
      expect(html).toContain(actorId ?? "Migración");
      expect(html).toContain("Sin motivo registrado");
      expect(html).not.toContain("Precio anterior");
      expect(html).not.toContain("0.00 USD");
    }
  );
});
