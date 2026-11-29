import "server-only";
import type { SeekAnswerKeySnapshot } from "@/lib/seek/types";
import { getSupabaseAdmin } from "@/lib/supabase/service";
import { signedReadUrls } from "@/server/storage/libraryFiles";

/** What the public answer page shows. Image URLs are short-lived signed links. */
export type PublicAnswerKey = {
  title: string;
  items: { itemId: string; name: string; imageUrl: string | null }[];
  pages: {
    pageNumber: number;
    imageUrl: string | null;
    rotation: 0 | 90 | 180 | 270;
    mirrored: boolean;
    finds: { itemId: string; box: [number, number, number, number] }[];
  }[];
};

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{22,128}$/;
const IMAGE_TTL_SECONDS = 60 * 60;

export function isAnswerKeyToken(token: string): boolean {
  return TOKEN_PATTERN.test(token);
}

function validBox(box: unknown): box is [number, number, number, number] {
  return Array.isArray(box) && box.length === 4 && box.every((n) => typeof n === "number" && Number.isFinite(n));
}

/** The answer key behind a QR token (throws on a database error): null if unknown, `{ revoked: true }` if its owner turned it off. */
export async function loadPublicAnswerKey(token: string): Promise<PublicAnswerKey | { revoked: true } | null> {
  if (!isAnswerKeyToken(token)) return null;
  const { data, error } = await getSupabaseAdmin()
    .from("seek_answer_keys")
    .select("title, snapshot, revoked_at")
    .eq("token", token)
    .maybeSingle();
  // A database error must not look like "not found": throw so the page shows a retryable error.
  if (error) throw new Error(`Could not load the answer key: ${error.message}`);
  if (!data) return null;
  if (data.revoked_at) return { revoked: true };

  const snapshot = data.snapshot as SeekAnswerKeySnapshot | null;
  if (!snapshot || snapshot.version !== 1) return null;

  const paths = [
    ...snapshot.items.map((i) => i.imagePath),
    ...snapshot.pages.filter((p) => p.finds.length > 0).map((p) => p.imagePath),
  ];
  const urls = await signedReadUrls(paths, IMAGE_TTL_SECONDS).catch(() => new Map<string, string>());

  return {
    title: String(data.title || snapshot.title || "Seek & Find"),
    items: snapshot.items.map((i) => ({ itemId: i.itemId, name: i.name, imageUrl: urls.get(i.imagePath) ?? null })),
    pages: snapshot.pages
      .filter((p) => p.finds.length > 0)
      .map((p) => ({
        pageNumber: p.pageNumber,
        imageUrl: urls.get(p.imagePath) ?? null,
        rotation: p.rotation,
        mirrored: Boolean(p.mirrored),
        finds: p.finds.filter((f) => validBox(f.box)),
      }))
      .sort((a, b) => a.pageNumber - b.pageNumber),
  };
}
