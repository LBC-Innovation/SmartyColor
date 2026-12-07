import type { PublicPriceList } from "@/lib/pricing/types";

export const WALGREENS_PRICE_SKU = "book.walgreens_local" as const;

/**
 * Our fee for the Same Day Print with Walgreens file, or null when the option must stay hidden:
 * the feature switch is off, the price list hasn't loaded, the item is missing (migration not
 * applied), not billable, or priced at $0. Same rule as book packages: no price, no option.
 */
export function walgreensFeeCents(prices: PublicPriceList | null, enabled: boolean): number | null {
  if (!enabled) return null;
  const price = prices?.[WALGREENS_PRICE_SKU];
  if (!price || !price.billable || price.listPriceCents == null || price.listPriceCents <= 0) return null;
  return price.listPriceCents;
}
