import "server-only";
import { SITE_URL } from "@/lib/siteUrl";
import type { OutgoingEmail } from "@/server/email/resend";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function oneLine(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function usd(cents: number | null): string {
  if (cents == null) return "unknown";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

export type SupportOrderLine = {
  id: string;
  title: string;
  albumId: string | null;
  status: string;
  fulfillment: string;
  totalCents: number | null;
  createdAt: string;
  printerStatus: string | null;
  trackingNumber: string | null;
  estimatedDelivery: string | null;
};

export type SupportRequestContext = {
  accountId: string;
  email: string;
  emailVerified: boolean;
  signInMethods: string[];
  /** The name on the account, which can differ from the one typed into the form. */
  accountName: string | null;
  accountStatus: string | null;
  planTier: string | null;
  walletCents: number | null;
  accountCreatedAt: string | null;
  albumCount: number | null;
  /** Newest first, capped; `orderCount` is the full count. */
  orders: SupportOrderLine[];
  orderCount: number | null;
  userAgent: string | null;
  client: {
    pageUrl: string | null;
    timeZone: string | null;
    locale: string | null;
    localTime: string | null;
    screen: string | null;
  };
  appVersion: string | null;
};

/**
 * A customer's "Contact for help" message for the support inbox. Reply-To is the customer, so a
 * plain reply reaches them. The account facts come first as readable rows, then the same facts as
 * JSON so an AI agent can pick them up without parsing the layout.
 */
export function supportRequestEmail(input: {
  to: string;
  name: string;
  message: string;
  /** ISO time the server received it. */
  sentAt: string;
  context: SupportRequestContext;
}): OutgoingEmail {
  const { context: c } = input;
  const name = oneLine(input.name);
  const sentUtc = new Date(input.sentAt).toUTCString();
  const customerTime = c.client.localTime
    ? `${c.client.localTime}${c.client.timeZone ? ` (${c.client.timeZone})` : ""}`
    : null;

  const rows: [string, string | null][] = [
    ["Name (from form)", name],
    ["Name on account", c.accountName],
    ["Email", c.email],
    ["Account ID", c.accountId],
    ["Sent", sentUtc],
    ["Customer's local time", customerTime],
    ["Email verified", c.emailVerified ? "Yes" : "No"],
    ["Sign-in methods", c.signInMethods.length ? c.signInMethods.join(", ") : null],
    ["Account created", c.accountCreatedAt ? new Date(c.accountCreatedAt).toUTCString() : null],
    ["Account status", c.accountStatus],
    ["Plan", c.planTier],
    ["Wallet balance", c.walletCents == null ? null : usd(c.walletCents)],
    ["Albums", c.albumCount == null ? null : String(c.albumCount)],
    ["Orders", c.orderCount == null ? null : String(c.orderCount)],
    ["Page they were on", c.client.pageUrl],
    ["Browser", c.userAgent],
    ["Screen", c.client.screen],
    ["Language", c.client.locale],
    ["App version", c.appVersion],
  ];
  const shownRows = rows.filter((r): r is [string, string] => Boolean(r[1]));

  const orderText = (o: SupportOrderLine) =>
    [
      `${o.title} — ${o.status}${o.fulfillment === "digital" ? " (print at home)" : ""}`,
      `order ${o.id}`,
      usd(o.totalCents),
      `placed ${new Date(o.createdAt).toUTCString()}`,
      o.printerStatus ? `printer: ${o.printerStatus}` : null,
      o.trackingNumber ? `tracking ${o.trackingNumber}` : null,
      o.estimatedDelivery ? `delivery ${o.estimatedDelivery}` : null,
      o.albumId ? `album ${o.albumId}` : null,
    ]
      .filter(Boolean)
      .join(" · ");

  const machine = {
    type: "support_request",
    sentAt: input.sentAt,
    name,
    message: input.message,
    ...c,
    adminUsersUrl: `${SITE_URL}/admin/users`,
  };

  const subject = `Help request from ${name} (${c.email})`;

  const text = [
    `New help request from ${name}`,
    "",
    "MESSAGE",
    input.message,
    "",
    "CUSTOMER",
    ...shownRows.map(([k, v]) => `${k}: ${v}`),
    "",
    `RECENT ORDERS${c.orderCount && c.orderCount > c.orders.length ? ` (newest ${c.orders.length} of ${c.orderCount})` : ""}`,
    ...(c.orders.length ? c.orders.map((o) => `- ${orderText(o)}`) : ["None"]),
    "",
    `Look them up: ${SITE_URL}/admin/users (search ${c.email})`,
    "Reply to this email to answer the customer directly.",
    "",
    "DATA (JSON, for agents)",
    JSON.stringify(machine, null, 2),
  ].join("\n");

  const cell = "padding:6px 10px;border-bottom:1px solid #eee;vertical-align:top;font-size:14px;";
  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f6f5fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1f1d2b;">
  <div style="max-width:680px;margin:0 auto;background:#fff;border-radius:16px;padding:24px;">
    <h1 style="margin:0 0 4px;font-size:20px;">Help request from ${escapeHtml(name)}</h1>
    <p style="margin:0 0 16px;color:#6b6880;font-size:14px;">${escapeHtml(sentUtc)} · reply to answer ${escapeHtml(c.email)} directly</p>
    <div style="white-space:pre-wrap;background:#f6f5fb;border-radius:12px;padding:16px;font-size:15px;line-height:1.5;">${escapeHtml(input.message)}</div>
    <h2 style="margin:24px 0 8px;font-size:16px;">Customer</h2>
    <table style="width:100%;border-collapse:collapse;">
      ${shownRows
        .map(
          ([k, v]) =>
            `<tr><td style="${cell}color:#6b6880;white-space:nowrap;">${escapeHtml(k)}</td><td style="${cell}word-break:break-word;">${escapeHtml(v)}</td></tr>`,
        )
        .join("\n      ")}
    </table>
    <h2 style="margin:24px 0 8px;font-size:16px;">Recent orders${
      c.orderCount && c.orderCount > c.orders.length ? ` (newest ${c.orders.length} of ${c.orderCount})` : ""
    }</h2>
    ${
      c.orders.length
        ? `<ul style="margin:0;padding-left:20px;font-size:14px;line-height:1.5;">${c.orders
            .map((o) => `<li>${escapeHtml(orderText(o))}</li>`)
            .join("")}</ul>`
        : `<p style="margin:0;font-size:14px;color:#6b6880;">None</p>`
    }
    <p style="margin:24px 0 0;font-size:14px;"><a href="${escapeHtml(`${SITE_URL}/admin/users`)}" style="color:#6d4aff;">Open Users in admin</a> and search ${escapeHtml(c.email)}.</p>
    <details style="margin-top:24px;"><summary style="font-size:13px;color:#6b6880;cursor:pointer;">Data for agents (JSON)</summary>
      <pre style="white-space:pre-wrap;word-break:break-word;font-size:12px;background:#f6f5fb;border-radius:8px;padding:12px;">${escapeHtml(JSON.stringify(machine, null, 2))}</pre>
    </details>
  </div>
</body></html>`;

  return { to: input.to, subject: oneLine(subject), html, text, replyTo: c.email };
}
