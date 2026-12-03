import { describe, expect, it } from "vitest";
import { welcomeEmail, welcomeExpiryEmail } from "@/server/email/lifecycleEmails";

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
