import "server-only";
import { welcomeGiftLastDay } from "@/lib/credits/welcomeGift";
import { ctaButtonHtml, logoRowHtml, REPLY_NOTE_TEXT, replyNoteRowHtml, withBrand } from "@/server/email/brand";
import type { OutgoingEmail } from "@/server/email/resend";

/**
 * Follow-up emails sent by the daily lifecycle job: an unfinished book reminder, a review request
 * after a book arrives, a thank-you when a friend's sign-up earns Share with a friend credit, and two
 * notices before the sign-up gift expires. The first two are marketing and carry an unsubscribe
 * link; the others are about the account.
 */

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function usd(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

type Layout = {
  to: string;
  subject: string;
  eyebrow: string;
  heading: string;
  paragraphs: string[];
  cta: { label: string; url: string };
  footer: string;
  unsubscribe?: { page: string; oneClick: string } | null;
};

function render(l: Layout): OutgoingEmail {
  const unsubscribeHtml = l.unsubscribe
    ? ` · <a href="${escapeHtml(l.unsubscribe.page)}" style="color:#94a3b8;">Unsubscribe from reminders</a>`
    : "";
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f4f6fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0a101a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fa;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;">
            ${logoRowHtml()}
            <tr>
              <td style="padding:24px 32px 8px;">
                <p style="margin:0 0 6px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;">${escapeHtml(l.eyebrow)}</p>
                <h1 style="margin:0;font-size:26px;line-height:1.25;font-weight:700;color:#0a101a;">${escapeHtml(l.heading)}</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px 0;font-size:16px;line-height:1.55;color:#1f2937;">
                ${l.paragraphs.map((p) => `<p style="margin:0 0 12px;">${escapeHtml(p)}</p>`).join("\n                ")}
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px 28px;">
                ${ctaButtonHtml(l.cta.url, l.cta.label)}
              </td>
            </tr>
            ${replyNoteRowHtml()}
          </table>
          <p style="margin:16px 0 0;font-size:12px;color:#94a3b8;">Colorful Memories · ${escapeHtml(l.footer)}${unsubscribeHtml}</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
  const text = [
    l.heading,
    "",
    ...l.paragraphs.flatMap((p) => [p, ""]),
    `${l.cta.label}: ${l.cta.url}`,
    "",
    REPLY_NOTE_TEXT,
    "",
    `Colorful Memories · ${l.footer}`,
    ...(l.unsubscribe ? [`Unsubscribe from reminders: ${l.unsubscribe.page}`] : []),
  ].join("\n");
  return withBrand({
    to: l.to,
    subject: l.subject,
    html,
    text,
    ...(l.unsubscribe
      ? { headers: { "List-Unsubscribe": `<${l.unsubscribe.oneClick}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } }
      : {}),
  });
}

export function unfinishedBookEmail(input: {
  to: string;
  bookTitle: string;
  pageCount: number;
  url: string;
  unsubscribe: { page: string; oneClick: string } | null;
}): OutgoingEmail {
  const title = input.bookTitle.trim() || "your coloring book";
  const pages = input.pageCount > 0 ? `${input.pageCount} pages` : "your pages";
  return render({
    to: input.to,
    subject: `Your coloring book is waiting: ${title}`,
    eyebrow: "Your book",
    heading: "Your coloring book is almost ready",
    paragraphs: [
      `You started "${title}" with ${pages}. Everything is saved just where you left it.`,
      "Pick a binding, check the pages and it's on its way. Printed books make a lovely keepsake for grandparents, too.",
    ],
    cta: { label: "Finish my book", url: input.url },
    footer: "Sent because you started a book and didn't order it yet.",
    unsubscribe: input.unsubscribe,
  });
}

/**
 * A prepaid book that hasn't been sent to print: it's already paid for, here's how far along it
 * is, and (when shipping was paid with it) why the delivery date may differ from the one shown at
 * purchase. `followUp` is the second and last nudge, two weeks after the first.
 */
export function prepaidBookEmail(input: {
  to: string;
  bookTitle: string;
  /** "spiral bound book", "hardcover book" and so on. */
  bookNoun: string;
  includedPages: number;
  pagesMade: number;
  shippingPrepaid: boolean;
  followUp: boolean;
  url: string;
  unsubscribe: { page: string; oneClick: string } | null;
}): OutgoingEmail {
  const title = input.bookTitle.trim() || "your coloring book";
  const made = Math.min(Math.max(input.pagesMade, 0), input.includedPages);
  const left = input.includedPages - made;
  const pages = (n: number) => `${n} coloring page${n === 1 ? "" : "s"}`;
  const progress =
    made === 0
      ? `It includes ${pages(input.includedPages)}, all still waiting for your photos.`
      : left > 0
        ? `You've made ${made} of its ${pages(input.includedPages)}, so ${left} more ${left === 1 ? "is" : "are"} still included.`
        : `All ${pages(input.includedPages)} are made. It just needs a last look before it goes to print.`;
  return render({
    to: input.to,
    subject: input.followUp
      ? `Still waiting for you: your prepaid book "${title}"`
      : `You've already paid for "${title}": let's finish it`,
    eyebrow: "Your prepaid book",
    heading: "Your book is paid for and waiting",
    paragraphs: [
      `Your ${input.bookNoun} "${title}" is already paid for. ${progress}`,
      input.shippingPrepaid
        ? "Shipping is paid too. The delivery date you saw when you bought the book was an estimate for that day: we print and ship once you finish the book and send it to print, so the actual date depends on when you do."
        : "When the pages look right, review the book and send it to print. We print and ship it as soon as you do.",
    ],
    cta: { label: "Finish my book", url: input.url },
    footer: "Sent because you have a prepaid book that hasn't been sent to print yet.",
    unsubscribe: input.unsubscribe,
  });
}

export function reviewRequestEmail(input: {
  to: string;
  digital: boolean;
  reviewUrl: string;
  unsubscribe: { page: string; oneClick: string } | null;
}): OutgoingEmail {
  return render({
    to: input.to,
    subject: input.digital ? "How did your coloring pages turn out?" : "How did your coloring book turn out?",
    eyebrow: "A quick favor",
    heading: input.digital ? "How did your pages turn out?" : "How did your book turn out?",
    paragraphs: [
      "We're a small family business, and a short review is the biggest help to other parents deciding whether to try us.",
      "It takes a minute. And if anything wasn't right, just reply to this email and we'll fix it.",
    ],
    cta: { label: "Leave a review", url: input.reviewUrl },
    footer: "Sent once, after your order.",
    unsubscribe: input.unsubscribe,
  });
}

export function referralCreditEmail(input: { to: string; amountCents: number; url: string; fromBook?: boolean }): OutgoingEmail {
  const amount = usd(input.amountCents);
  return render({
    to: input.to,
    subject: input.fromBook ? `Someone joined from your coloring book, and you earned ${amount}` : `Your friend joined, and you earned ${amount}`,
    eyebrow: "Share with a friend",
    heading: `${amount} added to your account`,
    paragraphs: [
      input.fromBook
        ? `Someone scanned the QR code on the back of your coloring book and just signed up with your share link, so we've added ${amount} to your wallet.`
        : `A friend you shared Colorful Memories with just signed up with your share link, so we've added ${amount} to your wallet.`,
      "Keep sharing your link: every friend who signs up through it adds to your wallet again.",
    ],
    cta: { label: "Share my link", url: input.url },
    footer: "Sent because your referral reward was added to your wallet.",
  });
}

function pagesPhrase(count: number): string {
  return `${count} free coloring ${count === 1 ? "page" : "pages"}`;
}


/**
 * The sign-up gift is about to expire. `today` is the last-day notice; otherwise it's the early
 * reminder. About the account's own balance, so it goes even to accounts that unsubscribed.
 */
export function welcomeExpiryEmail(input: {
  to: string;
  pages: number;
  unusedCents: number;
  expiresAt: string;
  today: boolean;
  url: string;
}): OutgoingEmail {
  const pages = pagesPhrase(input.pages);
  const one = input.pages === 1;
  const expire = one ? "expires" : "expire";
  const them = one ? "it" : "them";
  const day = welcomeGiftLastDay(input.expiresAt);
  return render({
    to: input.to,
    subject: input.today ? `Your remaining ${pages} ${expire} today` : `Your ${pages} ${expire} on ${day}`,
    eyebrow: "Your sign-up gift",
    heading: input.today ? `Your remaining ${pages} ${expire} today` : `Use your ${pages} by ${day}`,
    paragraphs: [
      input.today
        ? `You still have ${pages} (${usd(input.unusedCents)}) from your sign-up gift. ${one ? "It expires" : "They expire"} at the end of today, and whatever is left comes out of your wallet tonight.`
        : `You still have ${pages} (${usd(input.unusedCents)}) from your sign-up gift. Use ${them} by the end of ${day}; whatever is left after that expires.`,
      "Turn a few favorite photos into coloring pages, or put them toward a printed book.",
    ],
    cta: { label: "Make coloring pages", url: input.url },
    footer: "Sent because your sign-up gift is about to expire.",
  });
}

/**
 * Sent once, on the first sign-in after the sign-up gift lands: a welcome, what the gift is, and the
 * last day it can be used. About the account, so it has no unsubscribe link.
 */
export function welcomeEmail(input: {
  to: string;
  pages: number | null;
  giftCents: number;
  expiresAt: string;
  url: string;
}): OutgoingEmail {
  const day = welcomeGiftLastDay(input.expiresAt);
  const gift =
    input.pages && input.pages > 0 ? `${pagesPhrase(input.pages)} (${usd(input.giftCents)})` : `${usd(input.giftCents)} of free credit`;
  return render({
    to: input.to,
    subject: "Welcome to Colorful Memories",
    eyebrow: "Welcome",
    heading: "Welcome to Colorful Memories",
    paragraphs: [
      `Thanks for joining! As a welcome gift, we've added ${gift} to your wallet, so you can turn your family photos into coloring pages right away.`,
      `Your free welcome credits can be used for new coloring pages and books through ${day}. After that date they can no longer be used, and any welcome credit you haven't spent is removed from your wallet.`,
      "Pick a favorite photo to start, or put your pages toward a printed coloring book.",
    ],
    cta: { label: "Make your first page", url: input.url },
    footer: "Sent once, when you joined.",
  });
}
