/** A Walgreens store with a photo lab, as the store search returns it to the browser. */
export type WalgreensStore = {
  storeNumber: string;
  name: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  /** Miles from the zip code searched, when Walgreens returns it. */
  distanceMiles: number | null;
  /** Store hours as Walgreens returns them ("08:00 AM"), or null. */
  openTime: string | null;
  closeTime: string | null;
  phone: string | null;
};

export type WalgreensStoreSearch = {
  stores: WalgreensStore[];
  /** True when no API key is set and these are made-up sample stores for testing. */
  sample: boolean;
  /** Where "continue to Walgreens" goes (our affiliate link, or photo.walgreens.com). */
  handoffUrl: string;
  radiusMiles: number;
};

/** Where "continue to Walgreens" goes when the store search never ran (the server knows the affiliate link). */
export const WALGREENS_FALLBACK_URL = "https://photo.walgreens.com";

/** Default and wider search radius, in miles. */
export const WALGREENS_RADIUS_MILES = 25;
export const WALGREENS_RADIUS_OPTIONS = [10, 25, 50] as const;

/** A US zip code: five digits, optionally followed by -1234 (only the five are used). */
export function normalizeZip(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const match = /^\s*(\d{5})(?:-\d{4})?\s*$/.exec(input);
  return match ? match[1] : null;
}

/** The store as saved with the order: only what the instructions screen and admin show. */
export function pickupStoreFromInput(input: unknown): WalgreensStore | null {
  if (!input || typeof input !== "object") return null;
  const s = input as Record<string, unknown>;
  const text = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const storeNumber = text(s.storeNumber, 20);
  const name = text(s.name);
  if (!/^[A-Za-z0-9-]{1,20}$/.test(storeNumber) || !name) return null;
  const distance = typeof s.distanceMiles === "number" && Number.isFinite(s.distanceMiles) ? s.distanceMiles : null;
  return {
    storeNumber,
    name,
    street: text(s.street),
    city: text(s.city, 60),
    state: text(s.state, 2),
    zip: text(s.zip, 10),
    distanceMiles: distance == null ? null : Math.round(Math.max(0, distance) * 10) / 10,
    openTime: text(s.openTime, 20) || null,
    closeTime: text(s.closeTime, 20) || null,
    phone: text(s.phone, 20) || null,
  };
}

/** "123 Main St, Springfield, IL 62701" */
export function storeAddressLine(store: Pick<WalgreensStore, "street" | "city" | "state" | "zip">): string {
  return [store.street, [store.city, [store.state, store.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")]
    .filter(Boolean)
    .join(", ");
}
