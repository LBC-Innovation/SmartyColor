import "server-only";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import type { OAuthProvider } from "@/lib/auth/oauthProviders";
import { getSupabaseAdmin } from "@/lib/supabase/service";

/**
 * Profile pictures, kept in the public "avatars" bucket (migration 0058) at {user_id}/{random}.webp.
 *
 * On a Google or Facebook sign-in, an account with no avatar gets a small copy of the provider's
 * photo (once: removing it in Account stores "", which a later sign-in leaves alone). We copy instead of storing the provider's link because Facebook's photo links are signed
 * and stop working after a while. A person can remove it from Account.
 */
export const AVATARS_BUCKET = "avatars";

/** Square, and big enough for a sharp 56 px avatar on a 3x screen. */
const AVATAR_SIZE = 192;
const FETCH_TIMEOUT_MS = 4000;
const MAX_SOURCE_BYTES = 5 * 1024 * 1024;

function log(level: string, message: string, ctx: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ level, message, ...ctx }));
}

function bucket() {
  return getSupabaseAdmin().storage.from(AVATARS_BUCKET);
}

/** Only download photos from the providers' own image hosts, never from an arbitrary address. */
function isProviderImageHost(url: URL): boolean {
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return (
    host.endsWith(".googleusercontent.com") ||
    host === "graph.facebook.com" ||
    host === "platform-lookaside.fbsbx.com" ||
    host.endsWith(".fbcdn.net")
  );
}

/** Google photo links end in a size (=s96-c); ask for a bigger square instead. */
function largerGooglePhoto(url: string): string {
  return url.replace(/=s\d+(-c)?$/, `=s${AVATAR_SIZE * 2}-c`);
}

/**
 * Where the provider's photo lives. Facebook: ask the Graph API for a large one with the token the
 * sign-in just gave us (Supabase's stored link is a small, expiring thumbnail). Google: the
 * `picture` from its ID token, sized up.
 */
async function providerPhotoUrl(input: {
  provider: OAuthProvider;
  identityData: Record<string, unknown>;
  providerToken?: string | null;
}): Promise<string | null> {
  const meta = input.identityData;
  const stored = [meta.avatar_url, meta.picture].find((v): v is string => typeof v === "string" && v !== "");

  if (input.provider === "facebook" && input.providerToken) {
    try {
      const params = new URLSearchParams({
        redirect: "false",
        width: String(AVATAR_SIZE * 2),
        height: String(AVATAR_SIZE * 2),
        access_token: input.providerToken,
      });
      const res = await fetch(`https://graph.facebook.com/me/picture?${params}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      const body = (await res.json().catch(() => null)) as
        | { data?: { url?: string; is_silhouette?: boolean } }
        | null;
      // Facebook's grey placeholder isn't a photo of the person: keep our initials instead.
      if (body?.data?.is_silhouette) return null;
      if (body?.data?.url) return body.data.url;
    } catch (e) {
      log("warn", "Facebook photo lookup failed", { error: e instanceof Error ? e.message : String(e) });
    }
  }
  if (!stored) return null;
  return input.provider === "google" ? largerGooglePhoto(stored) : stored;
}

async function downloadImage(source: string): Promise<Buffer | null> {
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    return null;
  }
  if (!isProviderImageHost(url)) return null;
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("image/")) return null;
  const bytes = Buffer.from(await res.arrayBuffer());
  return bytes.byteLength > 0 && bytes.byteLength <= MAX_SOURCE_BYTES ? bytes : null;
}

/** The storage path behind one of our avatar URLs, or null for anything else. */
function storedAvatarPath(avatarUrl: string | null | undefined, userId: string): string | null {
  if (!avatarUrl) return null;
  const marker = `/storage/v1/object/public/${AVATARS_BUCKET}/`;
  const at = avatarUrl.indexOf(marker);
  if (at < 0) return null;
  const path = decodeURIComponent(avatarUrl.slice(at + marker.length).split("?")[0]);
  return path.startsWith(`${userId}/`) ? path : null;
}

/**
 * Give an account without an avatar a copy of its Google / Facebook photo. Best effort: a slow or
 * missing photo never blocks the sign-in, and an avatar the person already has is never replaced.
 */
export async function copyProviderAvatar(input: {
  userId: string;
  provider: OAuthProvider;
  identityData: Record<string, unknown>;
  providerToken?: string | null;
}): Promise<void> {
  const { userId } = input;
  const db = getSupabaseAdmin();
  try {
    const { data: profile } = await db.from("profiles").select("avatar_url").eq("id", userId).maybeSingle();
    // null = never had one. Anything else, even "" (removed on purpose in Account), is left alone.
    if (!profile || (profile as { avatar_url: string | null }).avatar_url !== null) return;

    const source = await providerPhotoUrl(input);
    if (!source) return;
    const original = await downloadImage(source);
    if (!original) return;
    const webp = await sharp(original)
      .rotate()
      .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: "cover" })
      .webp({ quality: 82 })
      .toBuffer();

    const path = `${userId}/${randomBytes(12).toString("hex")}.webp`;
    const { error: uploadError } = await bucket().upload(path, webp, {
      contentType: "image/webp",
      cacheControl: String(60 * 60 * 24 * 365),
    });
    if (uploadError) throw new Error(uploadError.message);
    const publicUrl = bucket().getPublicUrl(path).data.publicUrl;

    // Only if still empty, so two sign-ins at once can't overwrite each other's or a chosen photo.
    const { data: updated, error: updateError } = await db
      .from("profiles")
      .update({ avatar_url: publicUrl })
      .eq("id", userId)
      .is("avatar_url", null)
      .select("id");
    if (updateError || !updated?.length) {
      await bucket().remove([path]);
      if (updateError) throw new Error(updateError.message);
    }
  } catch (e) {
    log("warn", "Provider photo not copied", {
      userId,
      provider: input.provider,
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

/**
 * Remove the account's avatar and delete our stored copy, if any. The column is set to "" rather
 * than null so the next Google / Facebook sign-in doesn't copy the photo back.
 */
export async function removeAvatar(userId: string): Promise<{ error: string | null }> {
  const db = getSupabaseAdmin();
  const { data: profile, error: readError } = await db
    .from("profiles")
    .select("avatar_url")
    .eq("id", userId)
    .maybeSingle();
  if (readError) return { error: readError.message };
  const { error } = await db.from("profiles").update({ avatar_url: "" }).eq("id", userId);
  if (error) return { error: error.message };
  const path = storedAvatarPath((profile as { avatar_url: string | null } | null)?.avatar_url, userId);
  if (path) {
    const { error: removeError } = await bucket().remove([path]);
    if (removeError) log("warn", "Avatar file not removed", { userId, error: removeError.message });
  }
  return { error: null };
}

/** Delete every avatar file an account has (used when the account itself is deleted). */
export async function removeAllAvatarFiles(userId: string): Promise<void> {
  const { data, error } = await bucket().list(userId, { limit: 100 });
  if (error) throw new Error(error.message);
  const paths = (data ?? []).map((o) => `${userId}/${o.name}`);
  if (paths.length) {
    const { error: removeError } = await bucket().remove(paths);
    if (removeError) throw new Error(removeError.message);
  }
}
