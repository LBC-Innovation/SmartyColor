/**
 * Which shipments the daily "your book is on its way" email covers. It runs each morning for
 * orders that shipped on an earlier calendar day (US East Coast), looking back `lookbackDays` so a
 * missed run is caught the next morning. Orders that shipped today wait for tomorrow's run.
 */

/** Minutes the zone is ahead of UTC at `at` (negative west of Greenwich). */
function zoneOffsetMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"));
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

/** The UTC instant local midnight starts on the calendar day `at` falls on in `timeZone`. */
export function startOfDayInZone(at: Date, timeZone: string): Date {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const midnightAsUtc = Date.UTC(n("year"), n("month") - 1, n("day"));
  // The offset at local midnight, which can differ from `at`'s on a daylight-saving day.
  const guess = new Date(midnightAsUtc - zoneOffsetMinutes(at, timeZone) * 60_000);
  return new Date(midnightAsUtc - zoneOffsetMinutes(guess, timeZone) * 60_000);
}

/** [from, to): shipments in this range get the email on this run. */
export function shippedEmailWindow(
  now: Date,
  timeZone: string,
  lookbackDays = 3,
): { from: Date; to: Date } {
  const to = startOfDayInZone(now, timeZone);
  const from = startOfDayInZone(new Date(to.getTime() - (lookbackDays - 0.5) * 24 * 60 * 60_000), timeZone);
  return { from, to };
}
