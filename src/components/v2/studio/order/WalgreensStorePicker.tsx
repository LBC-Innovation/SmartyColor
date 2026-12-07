"use client";

import { Check, Loader2, MapPin, Search } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { WALGREENS_COPY } from "@/content/marketing";
import * as api from "@/lib/api/client";
import { cn } from "@/lib/cn";
import { track } from "@/lib/track";
import {
  normalizeZip,
  storeAddressLine,
  WALGREENS_RADIUS_MILES,
  WALGREENS_RADIUS_OPTIONS,
  type WalgreensStore,
} from "@/lib/walgreens/types";

type Props = {
  value: WalgreensStore | null;
  onChange: (store: WalgreensStore) => void;
};

/**
 * Zip code in, nearby Walgreens with a photo department out (name, address, distance, hours when
 * Walgreens returns them). Picking one saves it with the book. Analytics get counts and list
 * positions only, never the zip code or the store.
 */
export function WalgreensStorePicker({ value, onChange }: Props) {
  const idBase = useId();
  const [zip, setZip] = useState("");
  const [radius, setRadius] = useState<number>(WALGREENS_RADIUS_MILES);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ stores: WalgreensStore[]; sample: boolean; radiusMiles: number } | null>(null);

  async function search(nextRadius = radius, event?: FormEvent) {
    event?.preventDefault();
    const clean = normalizeZip(zip);
    if (!clean) {
      setError("Enter a 5-digit zip code.");
      return;
    }
    setError(null);
    setLoading(true);
    setRadius(nextRadius);
    const found = await api.searchWalgreensStores({ zip: clean, radiusMiles: nextRadius });
    setLoading(false);
    if (api.isError(found)) {
      setError(found.error.message);
      setResult(null);
      track("walgreens_store_search", { radius_miles: nextRadius, result_count: 0, sample: 0, ok: 0 });
      return;
    }
    setResult({ stores: found.data.stores, sample: found.data.sample, radiusMiles: found.data.radiusMiles });
    track("walgreens_store_search", {
      radius_miles: nextRadius,
      result_count: found.data.stores.length,
      sample: found.data.sample ? 1 : 0,
      ok: 1,
    });
  }

  const wider = WALGREENS_RADIUS_OPTIONS.find((r) => r > (result?.radiusMiles ?? radius));

  return (
    <div className="space-y-3 text-sm">
      <div>
        <p className="font-semibold text-v2-ink">{WALGREENS_COPY.storeHeading}</p>
        <p className="text-v2-muted">{WALGREENS_COPY.storeIntro}</p>
      </div>
      <form className="flex gap-2" onSubmit={(e) => void search(radius, e)}>
        <label htmlFor={`${idBase}-zip`} className="sr-only">
          Zip code
        </label>
        <input
          id={`${idBase}-zip`}
          className="v2-input min-w-0 flex-1"
          inputMode="numeric"
          autoComplete="postal-code"
          maxLength={10}
          placeholder="Zip code"
          value={zip}
          onChange={(e) => setZip(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${idBase}-error` : undefined}
        />
        <button type="submit" className="v2-btn-primary min-h-11 shrink-0 px-4" disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden /> : <Search className="h-4 w-4" aria-hidden />}
          Search
        </button>
      </form>
      {error ? (
        <p id={`${idBase}-error`} className="text-red-700" role="alert">
          {error}
        </p>
      ) : null}

      {result ? (
        <div role="status" aria-live="polite">
          {result.sample ? (
            <p className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">{WALGREENS_COPY.storeSample}</p>
          ) : null}
          {result.stores.length === 0 ? (
            <p className="text-v2-muted">{WALGREENS_COPY.storeNone}</p>
          ) : (
            <>
              <p className="mb-2 text-xs text-v2-muted">
                {result.stores.length} {result.stores.length === 1 ? "store" : "stores"} within {result.radiusMiles} miles
              </p>
              <ul className="space-y-2" aria-label="Walgreens stores">
                {result.stores.map((store, i) => {
                  const on = value?.storeNumber === store.storeNumber;
                  return (
                    <li key={store.storeNumber}>
                      <button
                        type="button"
                        aria-pressed={on}
                        className={cn(
                          "flex w-full items-start gap-3 rounded-xl border-2 px-3 py-2.5 text-left",
                          on ? "border-v2-primary bg-white" : "border-gray-200 bg-white hover:border-v2-primary/40",
                        )}
                        onClick={() => {
                          track("walgreens_store_selected", { position: i + 1, result_count: result.stores.length });
                          onChange(store);
                        }}
                      >
                        <span
                          className={cn(
                            "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2",
                            on ? "border-v2-primary bg-v2-primary text-white" : "border-gray-300",
                          )}
                          aria-hidden
                        >
                          {on ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className="font-semibold text-v2-ink">{store.name}</span>
                            {store.distanceMiles != null ? (
                              <span className="shrink-0 text-xs tabular-nums text-v2-muted">{store.distanceMiles} mi</span>
                            ) : null}
                          </span>
                          <span className="block text-v2-muted">{storeAddressLine(store)}</span>
                          {store.openTime && store.closeTime ? (
                            <span className="block text-xs text-v2-muted">
                              Store hours today: {store.openTime} to {store.closeTime}
                            </span>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {wider ? (
            <button
              type="button"
              className="mt-2 min-h-11 font-semibold text-v2-link underline-offset-2 hover:underline"
              disabled={loading}
              onClick={() => void search(wider)}
            >
              Search within {wider} miles
            </button>
          ) : null}
        </div>
      ) : null}

      {value ? (
        <p className="flex items-start gap-2 rounded-xl bg-v2-bg-subtle px-3 py-2 text-v2-ink">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-v2-primary" aria-hidden />
          <span>
            <span className="font-semibold">{value.name}</span>, {storeAddressLine(value)}
            <span className="mt-0.5 block text-xs text-v2-muted">{WALGREENS_COPY.storeRepickNote}</span>
          </span>
        </p>
      ) : (
        <p className="text-xs text-v2-muted">{WALGREENS_COPY.storeRepickNote}</p>
      )}
    </div>
  );
}
