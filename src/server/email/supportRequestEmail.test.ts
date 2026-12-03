import { describe, expect, it } from "vitest";
import { supportRequestEmail, type SupportRequestContext } from "@/server/email/supportRequestEmail";

const context: SupportRequestContext = {
  accountId: "user-123",
  email: "pat@example.com",
  emailVerified: true,
  signInMethods: ["google"],
  accountName: "Pat Doe",
  accountStatus: "active",
  planTier: "free",
  walletCents: 1250,
  accountCreatedAt: "2026-11-01T12:00:00.000Z",
  albumCount: 3,
  orders: [
    {
      id: "order-1",
      title: "Summer 2026",
      albumId: "album-1",
      status: "shipped",
      fulfillment: "print",
      totalCents: 2999,
      createdAt: "2026-11-20T12:00:00.000Z",
      printerStatus: "SHIPPED",
      trackingNumber: "1Z999",
      estimatedDelivery: "2026-11-28 to 2026-12-01",
    },
  ],
  orderCount: 1,
  userAgent: "Mozilla/5.0",
  client: { pageUrl: "https://colorfulmemories.net/home", timeZone: "America/Chicago", locale: "en-US", localTime: "Dec 2, 2026, 9:00 AM", screen: "390×844" },
  appVersion: "abc1234",
};

describe("supportRequestEmail", () => {
  const email = supportRequestEmail({
    to: "hello@colorfulmemories.net",
    name: "Pat\nDoe",
    message: "My book <b>never</b> arrived",
    sentAt: "2026-12-02T15:00:00.000Z",
    context,
  });

  it("goes to the inbox and replies reach the customer", () => {
    expect(email.to).toBe("hello@colorfulmemories.net");
    expect(email.replyTo).toBe("pat@example.com");
    expect(email.subject).toBe("Help request from Pat Doe (pat@example.com)");
  });

  it("carries the message, account and order details", () => {
    for (const fact of ["My book <b>never</b> arrived", "user-123", "pat@example.com", "$12.50", "order-1", "1Z999", "America/Chicago"]) {
      expect(email.text).toContain(fact);
    }
  });

  it("escapes the customer's words in the HTML", () => {
    expect(email.html).toContain("My book &lt;b&gt;never&lt;/b&gt; arrived");
    expect(email.html).not.toContain("<b>never</b>");
  });

  it("ends the text with parseable JSON for agents", () => {
    const json = email.text.split("DATA (JSON, for agents)\n")[1];
    const data = JSON.parse(json);
    expect(data).toMatchObject({ type: "support_request", accountId: "user-123", email: "pat@example.com", name: "Pat Doe" });
    expect(data.orders[0].id).toBe("order-1");
  });
});
