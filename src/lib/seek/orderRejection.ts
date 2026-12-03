/**
 * What checkout says when the server refuses a book's Seek & Find list (SEEK_PAGES_CHANGED).
 *
 * The first refusal is usually a real change (a page was redrawn while the order was open): the
 * list is asked for again and the customer looks at it. A second refusal in a row means asking
 * again in place isn't fixing it, so the customer is offered a reload of the book instead of the
 * same message on every tap (one customer tapped Place order 44 times in Dec 2026).
 */

export const SEEK_CHANGED_MESSAGE = "Your Seek & Find page just changed. Take a look and place the order again.";

export const SEEK_STUCK_MESSAGE =
  "Your Seek & Find pages need a refresh before this book can be ordered. Reload your book, check the pages at the front, then place the order.";

export function nextSeekRejection(previousCount: number): {
  count: number;
  offerReload: boolean;
  message: string;
} {
  const count = previousCount + 1;
  const offerReload = count >= 2;
  return { count, offerReload, message: offerReload ? SEEK_STUCK_MESSAGE : SEEK_CHANGED_MESSAGE };
}

/** The Seek & Find check hasn't answered for the pages as they are now (or it failed). */
export function seekNotSettledMessage(input: { isSeekBook: boolean; failed: boolean }): string {
  if (input.isSeekBook) {
    return input.failed
      ? "We couldn't check your Seek & Find page. Please try again in a moment."
      : "Your Seek & Find page is still being updated. Try again in a moment.";
  }
  return input.failed
    ? "We couldn't check your book. Please try again in a moment."
    : "We're still checking your book. Try again in a moment.";
}

/**
 * One log line for a refused Seek & Find list, with both counts, so a customer stuck on this can
 * be traced in the server logs (before this, it could only be rebuilt from their saved drafts).
 */
export function seekMismatchLogLine(input: {
  where: string;
  userId: string;
  orderId: string | null;
  /** Front pages the book that was sent has. */
  sentPages: number;
  /** Front pages the server works out from the same sheet versions. */
  serverPages: number;
  difficulty: string | null;
  itemCount: number;
}): string {
  return `[seek] SEEK_PAGES_CHANGED ${JSON.stringify(input)}`;
}
