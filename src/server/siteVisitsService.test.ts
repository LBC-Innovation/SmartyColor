import { describe, expect, it } from "vitest";
import { deviceFromUserAgent, isBotUserAgent, isPrivateVisitKey } from "@/server/siteVisitsService";
import { limitKeyForIp } from "@/server/guestUsageGuard";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const IPAD = "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID_TABLET = "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
// Facebook's in-app browser: a real person who tapped an ad, not the link previewer.
const FB_IN_APP = `${IPHONE} [FBAN/FBIOS;FBAV/480.0;FBBV/1;FBDV/iPhone16,1;FBMD/iPhone;FBSN/iOS;FBSV/18.0;FBSS/3;FBID/phone;FBLC/en_US;FBOP/5]`;

describe("site visit user agents", () => {
  it("keeps people, including in-app browsers from ads", () => {
    for (const ua of [IPHONE, IPAD, ANDROID_TABLET, MAC, FB_IN_APP]) expect(isBotUserAgent(ua)).toBe(false);
  });

  it("drops crawlers, link previews and empty agents", () => {
    for (const ua of ["Googlebot/2.1", "facebookexternalhit/1.1", "curl/8.4.0", "Mozilla/5.0 HeadlessChrome/120", "", null]) {
      expect(isBotUserAgent(ua)).toBe(true);
    }
  });

  it("sorts devices", () => {
    expect(deviceFromUserAgent(IPHONE)).toBe("mobile");
    expect(deviceFromUserAgent(FB_IN_APP)).toBe("mobile");
    expect(deviceFromUserAgent(IPAD)).toBe("tablet");
    expect(deviceFromUserAgent(ANDROID_TABLET)).toBe("tablet");
    expect(deviceFromUserAgent(MAC)).toBe("desktop");
  });
});

describe("private addresses", () => {
  it("skips local development and private networks", () => {
    for (const raw of ["127.0.0.1", "::1", "10.1.2.3", "192.168.1.20", "172.20.0.5", "fe80::1", "fd00::1"]) {
      expect(isPrivateVisitKey(limitKeyForIp(raw))).toBe(true);
    }
  });

  it("keeps public addresses", () => {
    for (const raw of ["203.0.113.7", "172.32.0.1", "2600:1700:abcd:1234::5"]) {
      expect(isPrivateVisitKey(limitKeyForIp(raw))).toBe(false);
    }
  });
});
