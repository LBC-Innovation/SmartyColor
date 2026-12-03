/**
 * Christmas 2026 shipping notices: the "check the estimated arrival dates" banner on the homepage,
 * gift page and every app page (admin included), and the "may not arrive before Christmas" warning on the order's price card.
 * Both turn themselves off on CHRISTMAS_DAY (US Pacific). From then on the admin overview shows a
 * reminder to delete this file and its callers (search for "@/lib/marketing/christmas").
 */
const ZONE = "America/Los_Angeles";

/** The banner and the warning show through the day before this. */
export const CHRISTMAS_DAY = "2026-12-25";
/** A shipping speed whose latest delivery date is on or after this may miss Christmas. */
export const CHRISTMAS_LATE_DELIVERY_FROM = "2026-12-24";

/** Today in US Pacific as YYYY-MM-DD (en-CA formats that way). */
function todayPacific(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** True until Christmas Day: the banner and the checkout warning may show. */
export function christmasNoticesActive(now: Date = new Date()): boolean {
  return todayPacific(now) < CHRISTMAS_DAY;
}

/** True from Christmas Day on: the code above has done its job and should be removed. */
export function christmasCleanupDue(now: Date = new Date()): boolean {
  return !christmasNoticesActive(now);
}

/**
 * True when a shipping speed's latest delivery date (Lulu's plain YYYY-MM-DD) lands on or after
 * Dec 24, while the notices are still on. Unknown dates never warn.
 */
export function mayMissChristmas(deliveryMax: string | null | undefined, now: Date = new Date()): boolean {
  if (!deliveryMax || !christmasNoticesActive(now)) return false;
  return deliveryMax.slice(0, 10) >= CHRISTMAS_LATE_DELIVERY_FROM;
}
