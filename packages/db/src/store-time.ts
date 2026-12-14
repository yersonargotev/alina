/**
 * The store's clock. The store is in Bogota, which has no daylight saving
 * time, so its wall clock is UTC-05:00 all year and a business day runs from
 * local midnight to local midnight.
 */
export const STORE_TIME_ZONE = "America/Bogota";

const STORE_UTC_OFFSET_HOURS = -5;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const ISO_DATE_LENGTH = 10;

/** The offset as an ISO 8601 suffix, "-05:00" */
export const STORE_UTC_OFFSET = `${STORE_UTC_OFFSET_HOURS < 0 ? "-" : "+"}${String(
  Math.abs(STORE_UTC_OFFSET_HOURS)
).padStart(2, "0")}:00`;

const onStoreClock = (instant: Date) =>
  new Date(instant.getTime() + STORE_UTC_OFFSET_HOURS * HOUR_MS);

/** The store's calendar date (YYYY-MM-DD) at an instant */
export const businessDate = (now = new Date()): string =>
  onStoreClock(now).toISOString().slice(0, ISO_DATE_LENGTH);

/** The hour (0–23) on the store's clock at an instant */
export const storeHour = (instant: Date): number =>
  onStoreClock(instant).getUTCHours();

/** The instant a business date (YYYY-MM-DD) starts */
export const storeDayStart = (date: string): Date =>
  new Date(`${date}T00:00:00${STORE_UTC_OFFSET}`);

/** The calendar date (YYYY-MM-DD) some days after another; negative goes back */
export const addDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, ISO_DATE_LENGTH);
