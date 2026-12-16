import "server-only";
import { CONTACT_EMAIL } from "@/content/marketing";
import { ctaButtonHtml, logoRowHtml, replyNoteRowHtml, withBrand } from "@/server/email/brand";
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

/** "Spiral bound" → "spiral bound book"; "Paperback" → "paperback". */
function noun(label: string): string {
  return /bound$/i.test(label) ? `${label.toLowerCase()} book` : label.toLowerCase();
}

export type PackageBindingChangedInput = {
  to: string;
  albumName: string;
  fromLabel: string;
  toLabel: string;
  /** Credit toward the book package (a dearer binding); 0 for a cheaper or same-priced one. */
  creditCents: number;
  /** The admin's reason, shown as written. */
  reason: string;
  /** Opens the album's book in the studio. */
  bookUrl: string;
};

/** Sent when Colorful Memories moves a customer's pre-paid book to another binding. */
export function packageBindingChangedEmail(input: PackageBindingChangedInput): OutgoingEmail {
  const subject = `Your pre-paid book is now a ${noun(input.toLabel)}`;
  const heading = `Your book is now a ${noun(input.toLabel)}`;

  const happened = [
    `Our team changed the pre-paid book for your album “${input.albumName}” from a ${noun(input.fromLabel)} to a ${noun(input.toLabel)}.`,
  ];

  const money: { label: string; value: string }[] = [
    { label: "Extra charge to you", value: usd(0) },
  ];
  if (input.creditCents > 0) {
    money.push({ label: "Added to your book package to cover the new binding", value: usd(input.creditCents) });
  }
  const moneyLead =
    input.creditCents > 0
      ? `A ${noun(input.toLabel)} costs more to print, and we've covered the difference. That credit is for this book's printing only, so it isn't added to your wallet balance.`
      : `Your book package pays for printing your ${noun(input.toLabel)}, just as it did before.`;
  const next =
    "Your photos, pages and included Creative Touch-Ups are unchanged. When you check out, printing is still paid by your package; shipping and its tax are paid as before.";
  const cta = "Open my book";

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
  const reasonHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px;background:#f5f1ff;border-radius:12px;">
                  <tr>
                    <td style="padding:14px 16px;font-size:15px;line-height:1.5;color:#1f2937;">
                      <p style="margin:0 0 4px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;">A note from us</p>
                      <p style="margin:0;white-space:pre-line;">${escapeHtml(input.reason)}</p>
                    </td>
                  </tr>
                </table>`;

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
            ${logoRowHtml()}
            <tr>
              <td style="padding:24px 32px 8px;">
                <p style="margin:0 0 6px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;">Pre-paid book</p>
                <h1 style="margin:0;font-size:28px;line-height:1.2;font-weight:700;color:#0a101a;">${escapeHtml(heading)}</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:8px 32px 0;font-size:16px;line-height:1.55;color:#1f2937;">
                ${h2("What happened")}
                ${happened.map(p).join("\n                ")}
                ${reasonHtml}
                ${h2("Your money")}
                ${p(moneyLead)}
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px;background:#f4f6fa;border-radius:12px;padding:8px 16px;">
                  ${moneyRows}
                </table>
                ${h2("What happens next")}
                ${p(next)}
              </td>
            </tr>
            <tr>
              <td style="padding:8px 32px 24px;">
                ${ctaButtonHtml(input.bookUrl, cta)}
              </td>
            </tr>
            ${replyNoteRowHtml()}
          </table>
          <p style="margin:16px 0 0;font-size:12px;color:#94a3b8;">Colorful Memories · Sent because we changed your pre-paid book.</p>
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
    "A note from us:",
    input.reason,
    "",
    "YOUR MONEY",
    moneyLead,
    ...money.map((m) => `- ${m.label}: ${m.value}`),
    "",
    "WHAT HAPPENS NEXT",
    next,
    "",
    `${cta}: ${input.bookUrl}`,
  ].join("\n");
  return withBrand({ to: input.to, subject, html, text, replyTo: CONTACT_EMAIL });
}
