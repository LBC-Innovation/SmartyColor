import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Request-scoped context so usage/error events can be attributed to a user (or, for people who
 * are not signed in, to their address and rough location) without threading ids through every
 * AI helper.
 */

/** Where a guest's request came from, as the hosting platform reported it. */
export type VisionGuest = {
  /** The guest-limit key: an IPv4 address, or "v6/<first four groups>" for IPv6. */
  ip: string;
  country: string | null;
  region: string | null;
  city: string | null;
  postal: string | null;
  latitude: number | null;
  longitude: number | null;
  /** Where the guest came from (their cm_attr cookie's last touch), for acquisition reports. */
  channel?: string | null;
  source?: string | null;
  campaign?: string | null;
};

type VisionContext = {
  userId: string | null;
  guest?: VisionGuest | null;
  /** Feature tag for per-feature cost reports (vision_usage_events.feature), e.g. "seek". */
  feature?: string | null;
  /** The album the call is for (vision_usage_events.project_id). */
  projectId?: string | null;
};

const storage = new AsyncLocalStorage<VisionContext>();

export function withVisionUser<T>(userId: string | null, fn: () => Promise<T>): Promise<T> {
  return storage.run({ userId }, fn);
}

export function withVisionGuest<T>(guest: VisionGuest | null, fn: () => Promise<T>): Promise<T> {
  return storage.run({ userId: null, guest }, fn);
}

export function currentVisionUserId(): string | null {
  return storage.getStore()?.userId ?? null;
}

export function currentVisionGuest(): VisionGuest | null {
  return storage.getStore()?.guest ?? null;
}

/**
 * Runs fn with every AI call inside it tagged with a feature and album, keeping the current
 * user or guest. Outside a request context the tag still applies (no user).
 */
export function withVisionFeature<T>(
  feature: string,
  projectId: string | null,
  fn: () => Promise<T>,
): Promise<T> {
  const current = storage.getStore();
  return storage.run({ userId: null, ...current, feature, projectId }, fn);
}

/**
 * Runs fn with every AI call inside it tagged with the album it's for (no feature), keeping the
 * current user, guest and feature. This is how a book's AI cost is measured.
 */
export function withVisionAlbum<T>(projectId: string | null, fn: () => Promise<T>): Promise<T> {
  const current = storage.getStore();
  return storage.run({ userId: null, ...current, projectId: projectId ?? current?.projectId ?? null }, fn);
}

/** The feature and album tags for the current call; null when there are neither. */
export function currentVisionFeature(): { feature: string | null; projectId: string | null } | null {
  const store = storage.getStore();
  if (!store?.feature && !store?.projectId) return null;
  return { feature: store.feature ?? null, projectId: store.projectId ?? null };
}
