import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { orderShippedEmail } = await import("@/server/email/orderShippedEmail");

const base = {
  to: "pat@example.com",
  orderId: "abcdef12-3456-7890-abcd-ef1234567890",
  title: "Summer at the Lake",
  bindingLabel: "Paperback",
  pageCount: 24,
  isGift: false,
  shipTo: ["Pat Doe", "1 Main St", "Austin TX 78701"],
  shippedAt: "2026-12-08T19:30:00Z",
  orderUrl: "https://colorfulmemories.net/orders/abcdef12",
};

describe("orderShippedEmail", () => {
  it("names the ship date, carrier, tracking and estimate", () => {
    const email = orderShippedEmail({
      ...base,
      carrier: "USPS",
      trackingNumber: "9400111",
      trackingUrls: ["https://tools.usps.com/go/TrackConfirmAction?tLabels=9400111"],
      shippingLevel: "MAIL",
      estimatedDeliveryMin: "2026-12-12",
      estimatedDeliveryMax: "2026-12-15",
    });
    expect(email.subject).toContain("ABCDEF12");
    expect(email.text).toContain("Tuesday, Dec 8");
    expect(email.text).toContain("Carrier: USPS");
    expect(email.text).toContain("Tracking number: 9400111");
    expect(email.text).toContain("USPS estimates delivery between Dec 12 and Dec 15.");
    expect(email.text).toContain("Track your package: https://tools.usps.com/");
    expect(email.text).toContain("We can't control shipping logistics");
    expect(email.html).toContain("Track your package");
  });

  it("falls back to the order page and says tracking will follow", () => {
    const email = orderShippedEmail(base);
    expect(email.html).toContain("View your order");
    expect(email.text).toContain("Tracking details aren't available yet");
    expect(email.text).not.toContain("estimates delivery");
  });

  it("says who a gift is headed to and drops non-web tracking links", () => {
    const email = orderShippedEmail({
      ...base,
      isGift: true,
      recipientName: "Grandma Jo",
      trackingUrls: ["javascript:alert(1)"],
    });
    expect(email.subject).toContain("gift");
    expect(email.text).toContain("on its way to Grandma Jo");
    expect(email.html).not.toContain("javascript:");
  });

  it("shows the cover thumbnail inline beside the order details", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff]);
    const email = orderShippedEmail({ ...base, coverThumb: { jpeg, width: 192, height: 248 } });
    expect(email.html).toContain('src="cid:book-cover" width="96" height="124"');
    expect(email.html).toContain('alt="Cover of Summer at the Lake"');
    expect(email.attachments).toContainEqual(
      expect.objectContaining({ contentId: "book-cover", contentType: "image/jpeg", content: jpeg }),
    );
  });

  it("leaves the cover out when the order has none", () => {
    const email = orderShippedEmail(base);
    expect(email.html).not.toContain("cid:book-cover");
    expect(email.attachments?.some((a) => a.contentId === "book-cover")).toBe(false);
  });

  it("escapes the book title", () => {
    const email = orderShippedEmail({ ...base, title: "<b>Ours</b>" });
    expect(email.html).not.toContain("<b>Ours</b>");
  });
});
