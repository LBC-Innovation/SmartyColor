import { jsonError, jsonResult } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import type { LibraryProjectPatch } from "@/lib/library/types";
import { THEME_NOT_ALLOWED_CODE, THEME_TOO_LONG_CODE } from "@/lib/designTheme";
import { isSeekDifficulty } from "@/lib/seek/types";
import * as library from "@/server/libraryService";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as LibraryProjectPatch;
  if (body.seekDifficulty !== undefined && body.seekDifficulty !== null && !isSeekDifficulty(body.seekDifficulty)) {
    return jsonError("That isn't a Seek & Find difficulty.", 422, "INVALID_INPUT");
  }
  if (body.seekTitle !== undefined && body.seekTitle !== null && typeof body.seekTitle !== "string") {
    return jsonError("That title isn't text.", 422, "INVALID_INPUT");
  }
  // Word Search is behind a per-account switch. Turning it off is always allowed.
  if (body.wordSearch !== undefined && body.wordSearch !== null && !auth.user.features.wordSearch) {
    return jsonError("Word Search isn't turned on for this account.", 403, "FEATURE_DISABLED");
  }
  const result = await library.updateProject(auth.user.id, id, body);
  if (result.error?.code === "NOT_FOUND") return jsonError(result.error.message, 404, "NOT_FOUND");
  if (result.error?.code === library.SEEK_LOCKED_CODE) return jsonError(result.error.message, 409, library.SEEK_LOCKED_CODE);
  if (result.error?.code === "INVALID_INPUT") return jsonResult(result, 422);
  if (result.error?.code === THEME_NOT_ALLOWED_CODE || result.error?.code === THEME_TOO_LONG_CODE) {
    return jsonResult(result, 422);
  }
  return jsonResult(result, result.error ? 500 : 200);
}

export async function DELETE(request: Request, { params }: Params) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const result = await library.deleteProject(auth.user.id, id);
  if (result.error?.code === "NOT_FOUND") return jsonError(result.error.message, 404, "NOT_FOUND");
  if (result.error?.code === "PACKAGE_ALBUM") return jsonError(result.error.message, 409, "PACKAGE_ALBUM");
  return jsonResult(result, result.error ? 500 : 200);
}
