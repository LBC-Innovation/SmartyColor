import { describe, expect, it } from "vitest";
import { usd4, usd4FromCents, usdCost } from "./format";

describe("usdCost", () => {
  it("keeps cents for a cent or more", () => {
    expect(usdCost(2)).toBe("$2.00");
    expect(usdCost(1234.5)).toBe("$1,234.50");
  });

  it("shows four decimals below a cent", () => {
    expect(usdCost(0.0005)).toBe("$0.0005");
    expect(usdCost(0.0041)).toBe("$0.0041");
  });

  it("never shows a real but tiny cost as $0.0000", () => {
    // About 24 MB kept for 3 days at $0.021 per GB-month.
    expect(usdCost(0.000049)).toBe("<$0.0001");
    expect(usdCost(1e-9)).toBe("<$0.0001");
  });

  it("shows exact zero and missing values plainly", () => {
    expect(usdCost(0)).toBe("$0.00");
    expect(usdCost(null)).toBe("—");
    expect(usdCost(Number.NaN)).toBe("—");
  });
});

describe("usd4 / usd4FromCents", () => {
  it("formats to four decimals", () => {
    expect(usd4(0.0412)).toBe("$0.0412");
    expect(usd4FromCents(4.12)).toBe("$0.0412");
    expect(usd4(0)).toBe("$0.0000");
  });

  it("marks tiny non-zero amounts instead of rounding to zero", () => {
    expect(usd4(0.00002)).toBe("<$0.0001");
    expect(usd4FromCents(0.002)).toBe("<$0.0001");
    expect(usd4(0.00005)).toBe("$0.0001");
  });
});
