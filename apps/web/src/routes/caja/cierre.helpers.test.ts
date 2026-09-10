import { describe, expect, it } from "bun:test";

import {
  differenceText,
  formatShiftDateTime,
  parseCashToCents,
} from "./cierre.helpers";

describe("parseCashToCents", () => {
  it("convierte pesos a centavos", () => {
    expect(parseCashToCents("100")).toBe(10_000);
    expect(parseCashToCents("100.50")).toBe(10_050);
    expect(parseCashToCents("100,50")).toBe(10_050);
  });

  it("tolera símbolo de moneda y espacios", () => {
    expect(parseCashToCents("  $1,250.75  ")).toBe(125_075);
  });

  it("rechaza vacío, texto y negativos", () => {
    expect(parseCashToCents("")).toBeNull();
    expect(parseCashToCents("   ")).toBeNull();
    expect(parseCashToCents("abc")).toBeNull();
    expect(parseCashToCents("-50")).toBeNull();
  });

  it("acepta cero", () => {
    expect(parseCashToCents("0")).toBe(0);
  });
});

describe("differenceText", () => {
  it("etiqueta exacto, sobrante y faltante", () => {
    expect(differenceText("exact")).toBe("Exacto");
    expect(differenceText("surplus")).toBe("Sobrante");
    expect(differenceText("shortage")).toBe("Faltante");
  });
});

describe("formatShiftDateTime", () => {
  it("formatea fecha y hora legibles", () => {
    const text = formatShiftDateTime("2026-09-04T14:05:00");
    expect(text.length).toBeGreaterThan(8);
    expect(text).toContain("2026");
  });
});
