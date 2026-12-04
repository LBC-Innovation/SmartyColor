"use client";

import { ExternalLink } from "lucide-react";
import { fullDateTime, relativeTime } from "@/components/v2/admin/format";

/** Shared formatting for addresses and the rough locations Vercel reports (Guests, customers). */

type PlaceInput = { city: string | null; region: string | null; country: string | null };

let countryNames: Intl.DisplayNames | null = null;
export function countryName(code: string | null): string | null {
  if (!code) return null;
  try {
    countryNames ??= new Intl.DisplayNames(["en"], { type: "region" });
    return countryNames.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

/** 🇺🇸 from "US"; empty for anything that isn't two letters. */
export function flag(code: string | null): string {
  if (!code || !/^[a-z]{2}$/i.test(code)) return "";
  return String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

/** "San Jose, CA, United States": most specific first. */
export function placeLabel(row: PlaceInput): string | null {
  const parts = [row.city, row.region, countryName(row.country)].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}

/** IPv6 addresses are grouped by their /64, stored as "v6/2001:db8:1:2". */
export function ipLabel(ip: string): string {
  return ip.startsWith("v6/") ? `${ip.slice(3)}::/64` : ip;
}

export function Place({ row }: { row: PlaceInput }) {
  const label = placeLabel(row);
  if (!label) return <span className="text-v2-muted">Unknown</span>;
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {row.country ? (
        <span aria-hidden className="shrink-0">
          {flag(row.country)}
        </span>
      ) : null}
      <span className="truncate">{label}</span>
    </span>
  );
}

export function When({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} title={fullDateTime(iso)} className="whitespace-nowrap">
      {relativeTime(iso)}
    </time>
  );
}

/** A link to the approximate point on OpenStreetMap, or "Unknown". */
export function MapPoint({ latitude, longitude }: { latitude: number | null; longitude: number | null }) {
  if (latitude == null || longitude == null) return <>Unknown</>;
  const url = `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=11/${latitude}/${longitude}`;
  return (
    <a href={url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 whitespace-nowrap text-v2-link hover:underline">
      {latitude.toFixed(3)}, {longitude.toFixed(3)}
      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
      <span className="sr-only">(opens a map in a new tab)</span>
    </a>
  );
}
