import { BOOK_PACKAGES_ENABLED } from "@/lib/auth/features";
import { summarizeLocalLibrary } from "@/lib/v2/migrateLocalLibrary";
import { STUDIO_PATH } from "@/lib/v2/guestSession";

/**
 * A new account starts by choosing its book (/studio/new), even when it only wants "Print as you
 * go". No album is made on its behalf: the choice makes the first one. `welcome=1` tells the
 * wizard this is the account's first album (it has nowhere to go "back" to).
 */
export const FIRST_ALBUM_PATH = "/studio/new?welcome=1";
export const FIRST_ALBUM_PARAM = "welcome";

/** Where a plain trip to the studio (or the site's front page) lands a brand-new account. */
const PLAIN_DESTINATIONS = new Set<string>([STUDIO_PATH, "/", "/home"]);

/**
 * Where a just-created (or just-confirmed) account goes. Only a plain trip to the studio is
 * redirected: an invite, a page the person came from, or guest pages on this device (which move
 * into the account's first album) all keep their destination.
 */
export async function firstAlbumDestination(destination: string | null): Promise<string> {
  const fallback = destination ?? STUDIO_PATH;
  if (destination !== null && !PLAIN_DESTINATIONS.has(destination)) return fallback;
  const guest = await summarizeLocalLibrary();
  if (guest.photos > 0) return STUDIO_PATH;
  // With book packages switched off the studio still opens the choice (it has no albums yet).
  return BOOK_PACKAGES_ENABLED ? FIRST_ALBUM_PATH : STUDIO_PATH;
}
