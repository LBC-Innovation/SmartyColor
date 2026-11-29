import "server-only";
import { CONTACT_EMAIL } from "@/content/marketing";
import type { OutgoingEmail } from "@/server/email/resend";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function usd(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

export type OrderReopenedInput = {
  to: string;
  orderId: string;
  title: string;
  /** Returned to the wallet. */
  refundedCents: number;
  /** Paid by a book package or code, which is freed to pay again. */
  coveredCents: number;
  /** What the admin wrote, if anything. */
  note: string | null;
  /** The book is back in the cart (false when the album is gone). */
  inCart: boolean;
  /** Opens the book in the studio, or the studio when there's no album. */
  editUrl: string;
  orderUrl: string;
};

/** Sent once when Colorful Memories reopens a paid order so the customer can change the book. */
export function orderReopenedEmail(input: OrderReopenedInput): OutgoingEmail {
  const shortId = input.orderId.slice(0, 8).toUpperCase();
  const subject = `“${input.title}” is back in your cart for changes`;
  const heading = input.inCart ? "Your book is back in your cart" : "Your book is ready for changes";

  const happened = [
    `We stopped the printer before your book “${input.title}” was printed, so you can make changes to it. This copy won't be printed or shipped.`,
    input.note ? `A note from us: ${input.note}` : null,
  ].filter((p): p is string => Boolean(p));

  const money: { label: string; value: string }[] = [];
  if (input.refundedCents > 0) {
    money.push({ label: "Back in your wallet balance", value: usd(input.refundedCents) });
  }
  if (input.coveredCents > 0) {
    money.push({ label: "Your book package or code, freed to pay for this book again", value: usd(input.coveredCents) });
  }
  const moneyLead =
    money.length > 0
      ? "Nothing you paid is lost. Here's where it went:"
      : "Nothing was charged for this order, so there's nothing to return.";

  const next = input.inCart
    ? "Nothing ships for this order. Your book is waiting in your cart with your format, cover, gift note and shipping choices saved. Its pages come from your album, so any changes you make there show up in the book."
    : "Nothing ships for this order. Your album is still in your account, so you can make your changes there and build the book again.";

  const steps = [
    "Open your book from the button below (sign in if asked).",
    "Make your changes: add, remove or redo pages, or update the cover.",
    "Flip through the preview and confirm it looks right.",
    `Place the order again. We get a fresh price from the printer, so shipping and tax can differ a little. ${
      input.coveredCents > 0
        ? "Your package pays its part again and your wallet balance covers the rest."
        : "Your wallet balance pays for it, as before."
    }`,
  ];
  const changedMind = "Changed your mind about the book? There's nothing more to do. Your money stays in your wallet balance for whenever you want it.";
  const follow = `Questions? Reply to this email or write to ${CONTACT_EMAIL}.`;
  const cta = "Edit my book";

  const p = (text: string) => `<p style="margin:0 0 12px;">${escapeHtml(text)}</p>`;
  const h2 = (text: string) =>
    `<h2 style="margin:20px 0 8px;font-size:17px;line-height:1.3;font-weight:700;color:#0a101a;">${escapeHtml(text)}</h2>`;
  const moneyRows = money
    .map(
      (m) => `<tr>
                    <td style="padding:6px 0;font-size:15px;color:#1f2937;">${escapeHtml(m.label)}</td>
                    <td align="right" style="padding:6px 0 6px 12px;font-size:15px;font-weight:700;color:#166534;white-space:nowrap;">${escapeHtml(m.value)}</td>
                  </tr>`,
    )
    .join("\n");

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
  </head>
  <body style="margin:0;padding:0;background:#f4f6fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0a101a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fa;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;">
            <tr>
              <td style="padding:32px 32px 8px;">
                <p style="margin:0 0 6px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;">Order ${escapeHtml(shortId)}</p>
                <h1 style="margin:0;font-size:28px;line-height:1.2;font-weight:700;color:#0a101a;">${escapeHtml(heading)}</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:8px 32px 0;font-size:16px;line-height:1.55;color:#1f2937;">
                ${h2("What happened")}
                ${happened.map(p).join("\n                ")}
                ${h2("Your money")}
                ${p(moneyLead)}
                ${
                  money.length > 0
                    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px;background:#f4f6fa;border-radius:12px;padding:8px 16px;">
                  ${moneyRows}
                </table>`
                    : ""
                }
                ${h2("What happens next")}
                ${p(next)}
                ${h2("What you can do")}
                <ol style="margin:0 0 12px;padding-left:22px;">
                  ${steps.map((s) => `<li style="margin:0 0 6px;">${escapeHtml(s)}</li>`).join("\n                  ")}
                </ol>
              </td>
            </tr>
            <tr>
              <td style="padding:8px 32px 8px;">
                <a href="${escapeHtml(input.editUrl)}" style="display:inline-block;background:#7446f0;color:#ffffff;text-decoration:none;font-weight:600;font-size:16px;padding:13px 24px;border-radius:999px;">${cta}</a>
                <a href="${escapeHtml(input.orderUrl)}" style="display:inline-block;margin-left:16px;color:#7446f0;text-decoration:none;font-weight:600;font-size:15px;padding:13px 0;">View the order</a>
              </td>
            </tr>
            <tr>
              <td style="padding:12px 32px 32px;font-size:15px;line-height:1.55;color:#475569;">
                ${p(changedMind)}
                <p style="margin:0;">${escapeHtml(follow)}</p>
              </td>
            </tr>
          </table>
          <p style="margin:16px 0 0;font-size:12px;color:#94a3b8;">Colorful Memories · Sent because we reopened your order for changes.</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    heading,
    "",
    "WHAT HAPPENED",
    ...happened,
    "",
    "YOUR MONEY",
    moneyLead,
    ...money.map((m) => `- ${m.label}: ${m.value}`),
    "",
    "WHAT HAPPENS NEXT",
    next,
    "",
    "WHAT YOU CAN DO",
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    "",
    `${cta}: ${input.editUrl}`,
    `View the order: ${input.orderUrl}`,
    "",
    changedMind,
    follow,
  ].join("\n");
  return { to: input.to, subject, html, text, replyTo: CONTACT_EMAIL };
}
