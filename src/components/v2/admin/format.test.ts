import { describe, expect, it } from "vitest";
import { isUnderACent, usd4, usdCost, usdExact } from "./format";

describe("usdCost (lists and tiles)", () => {
  it("always shows cents", () => {
    expect(usdCost(2)).toBe("$2.00");
    expect(usdCost(1234.5)).toBe("$1,234.50");
    expect(usdCost(0.0412)).toBe("$0.04");
  });

  it("shows a real cost under a cent as ~$0.00, never $0.0000", () => {
    // About 24 MB kept for 3 days at $0.021 per GB-month.
    expect(usdCost(0.000049)).toBe("~$0.00");
    expect(usdCost(0.0099)).toBe("~$0.00");
    expect(usdCost(1e-9)).toBe("~$0.00");
  });

  it("shows exact zero and missing values plainly", () => {
    expect(usdCost(0)).toBe("$0.00");
    expect(usdCost(null)).toBe("—");
    expect(usdCost(Number.NaN)).toBe("—");
  });
});

describe("usdExact (customer drawer)", () => {
  it("shows cents from a cent up", () => {
    expect(usdExact(2)).toBe("$2.00");
    expect(usdExact(0)).toBe("$0.00");
  });

  it("shows the real amount below a cent", () => {
    expect(usdExact(0.000049)).toBe("$0.000049");
    expect(usdExact(0.0005)).toBe("$0.0005");
    expect(usdExact(0.0041234)).toBe("$0.0041");
  });
});

describe("isUnderACent", () => {
  it("is true only for real costs below a cent", () => {
    expect(isUnderACent(0.004)).toBe(true);
    expect(isUnderACent(0)).toBe(false);
    expect(isUnderACent(0.01)).toBe(false);
    expect(isUnderACent(null)).toBe(false);
  });
});

describe("usd4 (AI rates)", () => {
  it("is unchanged", () => {
    expect(usd4(0.0412)).toBe("$0.0412");
  });
});
