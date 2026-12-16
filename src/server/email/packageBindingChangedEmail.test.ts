import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { packageBindingChangedEmail } = await import("@/server/email/packageBindingChangedEmail");

const base = {
  to: "pat@example.com",
  albumName: "Summer <at> the Lake",
  fromLabel: "Stapled booklet",
  toLabel: "Spiral bound",
  reason: "Upgraded so it lies flat, on us",
  bookUrl: "https://colorfulmemories.net/studio?album=a1&book=open",
};

describe("packageBindingChangedEmail", () => {
  it("names the new binding, the package credit and the reason, and charges nothing", () => {
    const email = packageBindingChangedEmail({ ...base, creditCents: 450 });
    expect(email.subject).toBe("Your pre-paid book is now a spiral bound book");
    expect(email.text).toContain("from a stapled booklet to a spiral bound book");
    expect(email.text).toContain("Extra charge to you: $0.00");
    expect(email.text).toContain("Added to your book package to cover the new binding: $4.50");
    expect(email.text).toContain("isn't added to your wallet balance");
    expect(email.text).toContain(base.reason);
    expect(email.html).toContain("Summer &lt;at&gt; the Lake");
    expect(email.html).not.toContain("<at>");
  });

  it("leaves the credit line out for a cheaper binding", () => {
    const email = packageBindingChangedEmail({ ...base, fromLabel: "Paperback", toLabel: "Stapled booklet", creditCents: 0 });
    expect(email.text).not.toContain("Added to your book package");
    expect(email.text).toContain("pays for printing your stapled booklet");
  });
});
