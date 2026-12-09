import "server-only";
import { shippingLevelLabel } from "@/lib/orders/shippingLevels";
import { CONTACT_EMAIL } from "@/content/marketing";
import type { OutgoingEmail } from "@/server/email/resend";
import { ctaButtonHtml, logoRowHtml, replyNoteRowHtml, withBrand } from "@/server/email/brand";
import { deliveryRange } from "@/server/email/orderConfirmationEmail";

const COVER_CID = "book-cover";

/** Shipping dates are shown on the US East Coast calendar; we don't store the buyer's zone. */
export const SHIPPED_EMAIL_TIME_ZONE = "America/New_York";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** "Tuesday, Dec 8" for the shipping moment, on the East Coast calendar. */
function shipDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    timeZone: SHIPPED_EMAIL_TIME_ZONE,
  });
}

/** Only http(s) links are shown; anything else from the printer is dropped. */
function safeUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export type OrderShippedInput = {
  to: string;
  orderId: string;
  title: string;
  /** e.g. "Paperback" */
  bindingLabel: string;
  /** Printed sides (blank backs included). */
  pageCount: number;
  blankBacks?: boolean;
  linedBacks?: boolean;
  isGift: boolean;
  /** The ship-to name, so a gift can say who it's headed to. */
  recipientName?: string | null;
  /** One line per address row, already in display order. */
  shipTo: string[];
  /** When the printer handed it to the carrier (ISO). */
  shippedAt: string;
  /** e.g. "USPS"; the line is left out without one. */
  carrier?: string | null;
  trackingNumber?: string | null;
  trackingUrls?: string[];
  /** Lulu's shipping level, e.g. "MAIL". */
  shippingLevel?: string | null;
  /** The carrier's estimated delivery window (YYYY-MM-DD). */
  estimatedDeliveryMin?: string | null;
  estimatedDeliveryMax?: string | null;
  orderUrl: string;
  coverThumb?: { jpeg: Uint8Array; width: number; height: number } | null;
};

/** Sent once, the morning after a printed book ships: date, tracking, delivery estimate and what to do if it goes wrong. */
export function orderShippedEmail(input: OrderShippedInput): OutgoingEmail {
  const shortId = input.orderId.slice(0, 8).toUpperCase();
  const subject = input.isGift
    ? `Your Colorful Memories gift is on its way! (order ${shortId})`
    : `Your Colorful Memories book is on its way! (order ${shortId})`;
  const shipped = shipDay(input.shippedAt);
  const recipient = input.recipientName?.trim() || null;
  const heading = input.isGift ? "Good news, your gift is on its way!" : "Good news, your book is on its way!";
  const headedTo = input.isGift && recipient ? `on its way to ${recipient}` : "headed your way";
  const lead = `“${input.title}” left our print partner${shipped ? ` on ${shipped}` : ""} and is ${headedTo}. Time to dust off the colored pencils!`;

  const carrier = input.carrier?.trim() || null;
  const trackingNumber = input.trackingNumber?.trim() || null;
  const trackingUrls = (input.trackingUrls ?? []).map(safeUrl).filter((u): u is string => Boolean(u));
  const primaryTrackingUrl = trackingUrls[0] ?? null;

  const tracking: [string, string][] = [];
  if (shipped) tracking.push(["Shipped", shipped]);
  if (carrier) tracking.push(["Carrier", carrier]);
  tracking.push(["Shipping speed", shippingLevelLabel(input.shippingLevel)]);
  if (trackingNumber) tracking.push(["Tracking number", trackingNumber]);

  const details: [string, string][] = [
    ["Order number", shortId],
    ["Book", input.title],
    ["Binding", input.bindingLabel],
    [
      "Pages",
      input.blankBacks
        ? `${Math.floor(input.pageCount / 2)}, each with a ${input.linedBacks ? "lined" : "blank"} back`
        : String(input.pageCount),
    ],
  ];

  const delivery = deliveryRange(input.estimatedDeliveryMin, input.estimatedDeliveryMax);
  const deliveryLine = delivery
    ? `${carrier ?? "Our shipping partner"} estimates delivery ${delivery.includes(" – ") ? `between ${delivery.replace(" – ", " and ")}` : `on ${delivery}`}.`
    : null;
  const noTracking = "Tracking details aren't available yet. We'll add them to your order page as soon as the carrier shares them.";
  const firstScan = "Tracking can take a day or so to show the first scan.";
  const disclaimer =
    "Once your book leaves the printer it's in the carrier's hands. We can't control shipping logistics or delays, so the dates and tracking here are what our shipping partner reports, not a guarantee.";
  const help =
    "If your book arrives damaged or with a printing problem, or hasn't arrived within 10 business days after its latest estimated delivery date, reply to this email within 30 days with your order number and a photo. We'll reprint and reship it for free, or refund what you paid for the book.";
  const cta = primaryTrackingUrl ? "Track your package" : "View your order";
  const ctaUrl = primaryTrackingUrl ?? input.orderUrl;
  const cover = input.coverThumb
    ? { width: Math.round(input.coverThumb.width / 2), height: Math.round(input.coverThumb.height / 2) }
    : null;

  const rowHtml = ([k, v]: [string, string]) =>
    `<tr><td style="padding:3px 0;color:#64748b;">${escapeHtml(k)}</td><td align="right" style="padding:3px 0;font-weight:600;color:#0a101a;">${escapeHtml(v)}</td></tr>`;
  const extraLinks =
    trackingUrls.length > 1
      ? `<p style="margin:8px 0 0;font-size:13px;color:#475569;">Your order shipped in ${trackingUrls.length} packages: ${trackingUrls
          .map((u, i) => `<a href="${escapeHtml(u)}" style="color:#7446f0;font-weight:600;">package ${i + 1}</a>`)
          .join(", ")}.</p>`
      : "";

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
                <p style="margin:0 0 6px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;">Shipping update</p>
                <h1 style="margin:0;font-size:28px;line-height:1.2;font-weight:700;color:#0a101a;">${escapeHtml(heading)}</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px 0;font-size:16px;line-height:1.55;color:#1f2937;">
                <p style="margin:0;">${escapeHtml(lead)}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px 0;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f1ff;border-radius:12px;">
                  <tr>
${cover ? `                    <td width="${cover.width + 16}" valign="top" style="padding:14px 0 14px 16px;">
                      <img src="cid:${COVER_CID}" width="${cover.width}" height="${cover.height}" alt="Cover of ${escapeHtml(input.title)}" style="display:block;border:0;border-radius:6px;box-shadow:0 1px 3px rgba(15,23,42,0.18);width:${cover.width}px;height:${cover.height}px;">
                    </td>
` : ""}                    <td valign="top" style="padding:14px 16px;font-size:15px;line-height:1.5;">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;">
                        ${details.map(rowHtml).join("\n                        ")}
                      </table>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px 0;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;">
                  <tr>
                    <td style="padding:14px 16px;font-size:15px;line-height:1.5;color:#064e3b;">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;">
                        ${tracking.map(rowHtml).join("\n                        ")}
                      </table>
${deliveryLine ? `                      <p style="margin:10px 0 0;"><strong>${escapeHtml(deliveryLine)}</strong></p>\n` : ""}                      <p style="margin:6px 0 0;font-size:13px;color:#047857;">${escapeHtml(primaryTrackingUrl || trackingNumber ? firstScan : noTracking)}</p>
                      ${extraLinks}
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:24px 32px 0;">
                ${ctaButtonHtml(ctaUrl, cta)}
${primaryTrackingUrl ? `                <p style="margin:12px 0 0;font-size:14px;text-align:center;"><a href="${escapeHtml(input.orderUrl)}" style="color:#7446f0;font-weight:600;">View your order</a></p>\n` : ""}              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px 0;font-size:15px;line-height:1.55;color:#1f2937;">
                <p style="margin:0 0 6px;font-weight:600;">Shipping to</p>
                <p style="margin:0;color:#475569;">${input.shipTo.map(escapeHtml).join("<br>")}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px 24px;font-size:13px;line-height:1.55;color:#64748b;">
                <p style="margin:0;padding-top:16px;border-top:1px solid #e5e7eb;">${escapeHtml(disclaimer)}</p>
                <p style="margin:8px 0 0;">${escapeHtml(help)}</p>
              </td>
            </tr>
            ${replyNoteRowHtml()}
          </table>
          <p style="margin:16px 0 0;font-size:12px;color:#94a3b8;">Colorful Memories · Sent because your order shipped.</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    heading,
    "",
    lead,
    "",
    ...details.map(([k, v]) => `${k}: ${v}`),
    "",
    ...tracking.map(([k, v]) => `${k}: ${v}`),
    ...(deliveryLine ? [deliveryLine] : []),
    ...trackingUrls.map((u, i) => (trackingUrls.length > 1 ? `Track package ${i + 1}: ${u}` : `Track your package: ${u}`)),
    primaryTrackingUrl || trackingNumber ? firstScan : noTracking,
    "",
    "Shipping to:",
    ...input.shipTo,
    "",
    `View your order: ${input.orderUrl}`,
    "",
    disclaimer,
    "",
    help,
  ].join("\n");

  const attachments: NonNullable<OutgoingEmail["attachments"]> = [];
  if (input.coverThumb) {
    attachments.push({
      filename: "book-cover.jpg",
      content: input.coverThumb.jpeg,
      contentId: COVER_CID,
      contentType: "image/jpeg",
    });
  }

  return withBrand({ to: input.to, subject, html, text, replyTo: CONTACT_EMAIL, attachments });
}
