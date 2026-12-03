import { describe, expect, it } from "vitest";
import { metaPlatform, metaPlatformFromSource, metaTag, metaTagForVisit } from "@/lib/marketing/meta";
import { classifyChannel } from "@/lib/marketing/channel";

describe("metaPlatform", () => {
  it("reads Meta's own site_source_name codes and common source names", () => {
    expect(metaPlatform({ utm_source: "fb" })).toBe("facebook");
    expect(metaPlatform({ utm_source: "ig" })).toBe("instagram");
    expect(metaPlatform({ utm_source: "Instagram" })).toBe("instagram");
    expect(metaPlatform({ utm_source: "msg" })).toBe("messenger");
    expect(metaPlatform({ utm_source: "an" })).toBe("audience_network");
  });

  it("reads the referring site and Meta's click id", () => {
    expect(metaPlatform({ referrer: "l.facebook.com" })).toBe("facebook");
    expect(metaPlatform({ referrer: "lm.facebook.com" })).toBe("facebook");
    expect(metaPlatform({ referrer: "l.instagram.com" })).toBe("instagram");
    expect(metaPlatform({ fbclid: "abc" })).toBe("meta");
  });

  it("leaves other sources alone, even with a stray fbclid", () => {
    expect(metaPlatform({ utm_source: "google", fbclid: "abc" })).toBeNull();
    expect(metaPlatform({ referrer: "pinterest.com" })).toBeNull();
    expect(metaPlatform({})).toBeNull();
    expect(metaPlatformFromSource("notfacebook.com")).toBeNull();
  });
});

describe("metaTag", () => {
  it("only counts clicks tagged as paid as ads", () => {
    const ad = { utm_source: "fb", utm_medium: "paid_social", utm_campaign: "holiday", fbclid: "x" };
    expect(classifyChannel(ad)).toBe("paid_social");
    expect(metaTag(ad)).toBe("ad");
    expect(metaTag({ utm_source: "facebook", utm_medium: "cpc" })).toBe("ad");
  });

  it("treats a link tagged like a post (the old fb-welcome link) as not paid", () => {
    expect(metaTag({ utm_source: "fb", utm_medium: "social", utm_campaign: "welcome", fbclid: "x" })).toBe("link");
  });

  it("calls a bare fbclid or referrer untagged", () => {
    expect(metaTag({ fbclid: "x" })).toBe("untagged");
    expect(metaTag({ referrer: "l.facebook.com" })).toBe("untagged");
  });

  it("does the same for stored visits", () => {
    expect(metaTagForVisit("paid_social", "fb", "holiday")).toBe("ad");
    expect(metaTagForVisit("organic_social", "fb", "welcome")).toBe("link");
    expect(metaTagForVisit("organic_social", "facebook", null)).toBe("untagged");
    expect(metaTagForVisit("organic_social", "facebook.com", null)).toBe("untagged");
  });
});
