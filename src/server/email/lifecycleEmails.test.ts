import { describe, expect, it } from "vitest";
import { prepaidBookEmail, referralCreditEmail, welcomeEmail, welcomeExpiryEmail } from "@/server/email/lifecycleEmails";

// Midnight US Eastern starting Jan 3 2027: the gift can be used through Saturday, January 2.
const EXPIRES_AT = "2027-01-03T05:00:00.000Z";

describe("welcomeExpiryEmail", () => {
  it("names the last usable day in the early reminder", () => {
    const email = welcomeExpiryEmail({
      to: "a@example.com",
      pages: 6,
      unusedCents: 60,
      expiresAt: EXPIRES_AT,
      today: false,
      url: "https://example.com/studio",
    });
    expect(email.subject).toBe("Your 6 free coloring pages expire on Saturday, January 2");
    expect(email.text).toContain("Use them by the end of Saturday, January 2");
    expect(email.text).toContain("$0.60");
  });

  it("says today on the last day, singular for one page", () => {
    const email = welcomeExpiryEmail({
      to: "a@example.com",
      pages: 1,
      unusedCents: 10,
      expiresAt: EXPIRES_AT,
      today: true,
      url: "https://example.com/studio",
    });
    expect(email.subject).toBe("Your remaining 1 free coloring page expires today");
    expect(email.text).toContain("It expires at the end of today");
  });
});

describe("welcomeEmail", () => {
  it("states the gift and the last day it can be used", () => {
    const email = welcomeEmail({ to: "a@example.com", pages: 10, giftCents: 100, expiresAt: EXPIRES_AT, url: "https://example.com/studio" });
    expect(email.subject).toBe("Welcome to Colorful Memories");
    expect(email.text).toContain("10 free coloring pages ($1.00)");
    expect(email.text).toContain("through Saturday, January 2. After that date they can no longer be used");
  });
});

describe("prepaidBookEmail", () => {
  const base = {
    to: "a@example.com",
    bookTitle: "Our 2026",
    bookNoun: "spiral bound book",
    includedPages: 40,
    pagesMade: 15,
    shippingPrepaid: false,
    followUp: false,
    url: "https://example.com/studio?album=x&book=open",
    unsubscribe: null,
  };

  it("says the book is already paid for and how far along it is", () => {
    const email = prepaidBookEmail(base);
    expect(email.subject).toContain("already paid");
    expect(email.text).toContain('Your spiral bound book "Our 2026" is already paid for.');
    expect(email.text).toContain("You've made 15 of its 40 coloring pages, so 25 more are still included.");
    expect(email.text).not.toContain("delivery date");
  });

  it("explains the delivery date can move when shipping was prepaid", () => {
    const email = prepaidBookEmail({ ...base, shippingPrepaid: true });
    expect(email.text).toContain("Shipping is paid too.");
    expect(email.text).toContain("delivery date you saw when you bought the book was an estimate");
    expect(email.html).toContain("actual date depends on when you do");
  });

  it("handles a book with no pages made and the follow-up subject", () => {
    const email = prepaidBookEmail({ ...base, pagesMade: 0, followUp: true });
    expect(email.subject).toContain("Still waiting for you");
    expect(email.text).toContain("It includes 40 coloring pages, all still waiting for your photos.");
  });
});

describe("referralCreditEmail", () => {
  it("says the friend signed up with the share link", () => {
    const email = referralCreditEmail({ to: "a@example.com", amountCents: 500, url: "https://example.com/share" });
    expect(email.subject).toBe("Your friend joined, and you earned $5.00");
    expect(email.text).toContain("signed up with your share link");
  });

  it("names the book's QR code when the sign-up came from it", () => {
    const email = referralCreditEmail({ to: "a@example.com", amountCents: 500, url: "https://example.com/share", fromBook: true });
    expect(email.subject).toBe("Someone joined from your coloring book, and you earned $5.00");
    expect(email.text).toContain("QR code on the back of your coloring book");
  });
});
