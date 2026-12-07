import { describe, expect, it, vi } from "vitest";
import { parseStoreResult, sampleStores, searchPhotoStores, walgreensHandoffUrl } from "@/server/walgreens/storeLocator";

const KEYS = { WALGREENS_API_KEY: "test-key", WALGREENS_AFF_ID: "test-aff", WALGREENS_API_BASE: "https://services-qa.walgreens.com" };

function apiResult(storeNumber: string, distance: number, name = `Store ${storeNumber}`) {
  return {
    storeNumber,
    distance,
    store: {
      name,
      storeOpenTime: "08:00 AM",
      storeCloseTime: "10:00 PM",
      address: { street: `${storeNumber} Main St`, city: "Testville", state: "IL", zip: "60601" },
      phone: { areaCode: "312", number: "555-0100" },
    },
  };
}

function okFetch(body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));
}

describe("searchPhotoStores", () => {
  it("posts the zip, radius and photo-lab filter to the v2 search and keeps the key server-side", async () => {
    const fetch = okFetch({ results: [apiResult("2", 3.25), apiResult("1", 0.84)] });
    const result = await searchPhotoStores({ zip: "60601", radiusMiles: 25 }, { env: { ...KEYS, WALGREENS_AFFILIATE_URL: "https://example.com/aff" }, fetch });

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://services-qa.walgreens.com/api/stores/search/v2");
    expect(init.method).toBe("POST");
    const sent = JSON.parse(init.body as string);
    expect(sent).toMatchObject({ apiKey: "test-key", affId: "test-aff", zip: "60601", r: "25", requestType: "locator", filterOptions: ["phi"] });

    expect(result.error).toBeNull();
    expect(result.data!.sample).toBe(false);
    expect(result.data!.handoffUrl).toBe("https://example.com/aff");
    // Nearest first, and nothing in the result carries the key.
    expect(result.data!.stores.map((s) => s.storeNumber)).toEqual(["1", "2"]);
    expect(JSON.stringify(result.data)).not.toContain("test-key");
    expect(result.data!.stores[0]).toMatchObject({
      name: "Store 1",
      street: "1 Main St",
      city: "Testville",
      state: "IL",
      zip: "60601",
      distanceMiles: 0.8,
      openTime: "08:00 AM",
      closeTime: "10:00 PM",
      phone: "(312) 555-0100",
    });
  });

  it("treats an empty or missing results list as no stores", async () => {
    const result = await searchPhotoStores({ zip: "99999" }, { env: KEYS, fetch: okFetch({ filter: {} }) });
    expect(result.error).toBeNull();
    expect(result.data!.stores).toEqual([]);
  });

  it("reports an upstream error without leaking details", async () => {
    const fetch = vi.fn(async () => new Response("nope", { status: 503 }));
    const result = await searchPhotoStores({ zip: "60601" }, { env: KEYS, fetch });
    expect(result.data).toBeNull();
    expect(result.error?.code).toBe("UPSTREAM");
  });

  it("reports a network failure as upstream", async () => {
    const fetch = vi.fn(async () => {
      throw new Error("ECONNRESET");
    });
    const result = await searchPhotoStores({ zip: "60601" }, { env: KEYS, fetch });
    expect(result.error?.code).toBe("UPSTREAM");
  });
});

describe("fixture fallback without keys", () => {
  it("returns obviously fake sample stores and never calls Walgreens", async () => {
    const fetch = vi.fn();
    const result = await searchPhotoStores({ zip: "60601" }, { env: {}, fetch: fetch as unknown as typeof globalThis.fetch });
    expect(fetch).not.toHaveBeenCalled();
    expect(result.data!.sample).toBe(true);
    expect(result.data!.stores.length).toBeGreaterThan(0);
    for (const store of result.data!.stores) {
      expect(store.name).toMatch(/^Sample Store \d+$/);
      expect(store.street).toContain("not a real store");
      expect(store.zip).toBe("");
    }
  });

  it("needs both the key and the affiliate id", async () => {
    const fetch = vi.fn();
    const result = await searchPhotoStores({ zip: "60601" }, { env: { WALGREENS_API_KEY: "k" }, fetch: fetch as unknown as typeof globalThis.fetch });
    expect(fetch).not.toHaveBeenCalled();
    expect(result.data!.sample).toBe(true);
  });

  it("sample stores have unique numbers", () => {
    const numbers = sampleStores(5).map((s) => s.storeNumber);
    expect(new Set(numbers).size).toBe(5);
  });
});

describe("walgreensHandoffUrl", () => {
  it("falls back to Walgreens Photo with a warning when the affiliate link is missing", () => {
    const warn = vi.spyOn(console, "log").mockImplementation(() => undefined);
    expect(walgreensHandoffUrl({})).toBe("https://photo.walgreens.com");
    expect(warn.mock.calls.some(([line]) => String(line).includes("WALGREENS_AFFILIATE_URL"))).toBe(true);
  });

  it("refuses a non-https affiliate link", () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    expect(walgreensHandoffUrl({ WALGREENS_AFFILIATE_URL: "javascript:alert(1)" })).toBe("https://photo.walgreens.com");
  });
});

describe("parseStoreResult", () => {
  it("drops results with no store number", () => {
    expect(parseStoreResult({ store: { name: "x" } })).toBeNull();
    expect(parseStoreResult(null)).toBeNull();
  });
});
