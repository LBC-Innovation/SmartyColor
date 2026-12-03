/**
 * The last day the sign-up gift can be used, as customers read it: "Saturday, January 2".
 * `expiresAt` is midnight US Eastern at the start of the day after, so step back a moment.
 */
export function welcomeGiftLastDay(expiresAt: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "America/New_York",
  }).format(new Date(Date.parse(expiresAt) - 1));
}
