import { describe, expect, it } from "vitest";
import { CONTACT_EMAIL } from "@/content/marketing";
import { ctaButtonHtml, LOGO_CID, REPLY_NOTE } from "@/server/email/brand";
import { welcomeEmail } from "@/server/email/lifecycleEmails";
import { orderCanceledEmail } from "@/server/email/orderCanceledEmail";

describe("email branding", () => {
  it("makes the button a full-width bar and escapes its link once", () => {
    const html = ctaButtonHtml("https://example.com/a?x=1&y=2", "Go <now>");
    expect(html).toContain('width="100%"');
    expect(html).toContain("display:block;width:100%");
    expect(html).toContain('href="https://example.com/a?x=1&amp;y=2"');
    expect(html).toContain("Go &lt;now&gt;");
  });

  it("gives the welcome email the logo, a full-width button, the reply note and our Reply-To", () => {
    const email = welcomeEmail({ to: "a@example.com", pages: 10, giftCents: 100, expiresAt: "2027-01-03T05:00:00.000Z", url: "https://example.com/studio" });
    expect(email.html).toContain(`cid:${LOGO_CID}`);
    expect(email.attachments?.some((a) => a.contentId === LOGO_CID)).toBe(true);
    expect(email.html).toContain("display:block;width:100%");
    expect(email.html).toContain(REPLY_NOTE);
    expect(email.text).toContain(REPLY_NOTE);
    expect(email.replyTo).toBe(CONTACT_EMAIL);
    expect(email.html).toContain(">ColorfulMemories.net</a>");
    expect(email.text).toContain("ColorfulMemories.net: https://");
  });

  it("brands order emails too, with the logo attached only once", () => {
    const email = orderCanceledEmail({
      to: "a@example.com",
      orderId: "abcdef12-0000-0000-0000-000000000000",
      title: "Our summer",
      orderUrl: "https://example.com/orders/1",
      refundedCents: 0,
      canceledByAdmin: false,
    } as Parameters<typeof orderCanceledEmail>[0]);
    expect(email.attachments?.filter((a) => a.contentId === LOGO_CID)).toHaveLength(1);
    expect(email.text).toContain(REPLY_NOTE);
    expect(email.text).toContain("ColorfulMemories.net: https://");
  });
});
