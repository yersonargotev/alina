import { z } from "zod";

// Catalog prices, option price effects and encargo amounts are integer USD
// cents in the API. Agents see and send exact decimal strings instead.

const amountPattern = /^(?<sign>-?)(?<units>\d+)(?:\.(?<fraction>\d{1,2}))?$/;

/** API cents as an exact decimal string: `1250` -> `"12.50"` */
export const centsToAmount = (cents: number) => {
  const sign = cents < 0 ? "-" : "";
  const absolute = Math.abs(cents);
  const units = Math.trunc(absolute / 100);
  const fraction = String(absolute % 100).padStart(2, "0");
  return `${sign}${units}.${fraction}`;
};

/** An agent's decimal string as API cents: `"12.5"` -> `1250` */
export const amountToCents = (amount: string) => {
  const match = amountPattern.exec(amount);
  if (!match) {
    throw new Error(`Not a money amount: ${amount}`);
  }
  const { sign, units = "0", fraction = "" } = match.groups ?? {};
  const cents = Number(units) * 100 + Number(fraction.padEnd(2, "0"));
  return sign === "-" ? -cents : cents;
};

/** Tool input for a money amount; convert it with `amountToCents` */
export const moneyAmount = z
  .string()
  .regex(
    amountPattern,
    "Monto decimal con hasta 2 decimales, por ejemplo 12.50"
  )
  .describe('Exact amount in US dollars as a decimal string, e.g. "12.50"');
