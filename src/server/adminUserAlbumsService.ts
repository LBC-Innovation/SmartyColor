import "server-only";
import type { ApiResult } from "@/lib/api/types";
import type {
  AdminAlbum,
  AdminAlbumPhoto,
  AdminAlbumPrepaid,
  AdminBookPageStatus,
  AdminUserAlbums,
  PackageBindingChangeResult,
  PackageBindingOption,
  PackageBindingQuote,
  PackageSlotAction,
  PackageSlotEvent,
  PackageSlotEventsPage,
  PackageSlotsResult,
} from "@/lib/admin/userAlbums";
import { BOOK_BINDINGS, withBlankBacks, type BookBindingId } from "@/lib/print/bookBindings";
import { clientOrigin } from "@/lib/auth/clientOrigin";
import { coveredPrintPages } from "@/lib/purchaseCodes/types";
import { getSupabaseAdmin, getSupabaseAuth } from "@/lib/supabase/service";
import { packageBindingChangedEmail } from "@/server/email/packageBindingChangedEmail";
import { sendEmail } from "@/server/email/resend";
import { pricePrintOrder } from "@/server/pricingService";

function log(level: string, message: string, ctx: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ level, message, ...ctx }));
}

/** Long id lists go to PostgREST as a query string, so ask in pieces. */
const CHUNK = 150;

function chunks<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) out.push(items.slice(i, i + CHUNK));
  return out;
}

/** Every album the customer owns or was invited to, with each photo's page and version counts. */
export async function getUserAlbums(userId: string): Promise<ApiResult<AdminUserAlbums>> {
  const db = getSupabaseAdmin();
  const projectCols = "id, user_id, name, created_at, updated_at, design_theme, story_phase, generated_story";

  const [owned, memberships] = await Promise.all([
    db.from("library_projects").select(projectCols).eq("user_id", userId),
    db.from("library_project_shares").select("project_id, status").eq("user_id", userId),
  ]);
  if (owned.error) return { data: null, error: { message: owned.error.message } };
  if (memberships.error) return { data: null, error: { message: memberships.error.message } };

  const shareStatus = new Map((memberships.data ?? []).map((m) => [m.project_id as string, m.status as string]));
  const ownedIds = new Set((owned.data ?? []).map((p) => p.id as string));
  const sharedIds = [...shareStatus.keys()].filter((id) => !ownedIds.has(id));
  const shared = sharedIds.length ? await db.from("library_projects").select(projectCols).in("id", sharedIds) : { data: [], error: null };
  if (shared.error) return { data: null, error: { message: shared.error.message } };

  const projects = [...(owned.data ?? []), ...(shared.data ?? [])];
  const projectIds = projects.map((p) => p.id as string);
  if (projectIds.length === 0) return { data: { albums: [] }, error: null };

  const [photoRes, shareRes, orderRes, codeRes] = await Promise.all([
    Promise.all(
      chunks(projectIds).map((ids) =>
        db
          .from("library_photos")
          .select("id, project_id, position, file_name, orientation, width, height, created_at, uploaded_by, user_id, edit_count, active_revision_id")
          .in("project_id", ids),
      ),
    ),
    Promise.all(chunks(projectIds).map((ids) => db.from("library_project_shares").select("project_id").in("project_id", ids))),
    Promise.all(chunks(projectIds).map((ids) => db.from("book_orders").select("project_id").in("project_id", ids))),
    Promise.all(
      chunks(projectIds).map((ids) =>
        db
          .from("purchase_codes")
          .select(
            "id, code, project_id, source, status, binding_id, backs_included, included_pages, pages_used, package_price_cents, paid_with, book_order_id, refunded_at",
          )
          .in("project_id", ids),
      ),
    ),
  ]);
  const firstError = [...photoRes, ...shareRes, ...orderRes, ...codeRes].find((r) => r.error)?.error;
  if (firstError) return { data: null, error: { message: firstError.message } };

  const photos = photoRes.flatMap((r) => r.data ?? []);
  const revisions = await Promise.all(
    chunks(photos.map((p) => p.id as string)).map((ids) => db.from("library_sheet_revisions").select("id, photo_id, kind").in("photo_id", ids)),
  );
  const revError = revisions.find((r) => r.error)?.error;
  if (revError) return { data: null, error: { message: revError.message } };

  // The pre-paid book each album has (at most one, any status), which photos it includes, and
  // which pages outside it were paid from the wallet.
  const codes = codeRes.flatMap((r) => r.data ?? []);
  const codeByProject = new Map(codes.map((c) => [c.project_id as string, c]));
  const [useRes, chargeRes] = await Promise.all([
    Promise.all(
      chunks(codes.map((c) => c.id as string)).map((ids) =>
        db.from("purchase_code_photos").select("code_id, photo_id, brought_in, granted_by, granted_extra").in("code_id", ids),
      ),
    ),
    Promise.all(
      chunks(photos.filter((p) => codeByProject.has(p.project_id as string)).map((p) => p.id as string)).map((ids) =>
        db
          .from("credit_ledger")
          .select("reference_id")
          .eq("reference_type", "library_photo")
          .eq("reason", "sheet_generation")
          .in("reference_id", ids),
      ),
    ),
  ]);
  const codeError = [...useRes, ...chargeRes].find((r) => r.error)?.error;
  if (codeError) return { data: null, error: { message: codeError.message } };
  const uses = new Map(useRes.flatMap((r) => r.data ?? []).map((u) => [u.photo_id as string, u]));
  const charged = new Set(chargeRes.flatMap((r) => r.data ?? []).map((r) => r.reference_id as string));

  const revKind = new Map<string, string>();
  const sheets = new Map<string, number>();
  const others = new Map<string, number>();
  for (const r of revisions.flatMap((x) => x.data ?? [])) {
    const photoId = r.photo_id as string;
    revKind.set(r.id as string, r.kind as string);
    const target = r.kind === "sheet" ? sheets : others;
    target.set(photoId, (target.get(photoId) ?? 0) + 1);
  }

  const countBy = (rows: Array<{ project_id: unknown }>) => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.project_id as string, (m.get(r.project_id as string) ?? 0) + 1);
    return m;
  };
  const shareCounts = countBy(shareRes.flatMap((r) => r.data ?? []));
  const orderCounts = countBy(orderRes.flatMap((r) => r.data ?? []));

  const bookPage = (photoId: string, projectId: string, hasPage: boolean): AdminBookPageStatus | null => {
    if (!codeByProject.has(projectId)) return null;
    const use = uses.get(photoId);
    if (use) return use.granted_by ? "granted" : use.brought_in ? "brought_in" : "included";
    if (!hasPage) return "no_page";
    return charged.has(photoId) ? "extra_paid" : "extra";
  };

  const photosByProject = new Map<string, AdminAlbumPhoto[]>();
  for (const p of photos) {
    const id = p.id as string;
    const active = p.active_revision_id as string | null;
    const list = photosByProject.get(p.project_id as string) ?? [];
    list.push({
      id,
      position: (p.position as number) ?? 0,
      fileName: (p.file_name as string | null) ?? null,
      orientation: (p.orientation as string | null) ?? null,
      width: (p.width as number | null) ?? null,
      height: (p.height as number | null) ?? null,
      createdAt: p.created_at as string,
      uploadedByOther: p.uploaded_by != null && p.uploaded_by !== p.user_id,
      sheetCount: sheets.get(id) ?? 0,
      otherVersionCount: others.get(id) ?? 0,
      editCount: (p.edit_count as number | null) ?? 0,
      activeVersionKind: active ? (revKind.get(active) ?? "missing") : null,
      bookPage: bookPage(id, p.project_id as string, (sheets.get(id) ?? 0) > 0),
    });
    photosByProject.set(p.project_id as string, list);
  }

  const albums: AdminAlbum[] = projects.map((p) => {
    const id = p.id as string;
    const isOwner = p.user_id === userId;
    return {
      id,
      name: (p.name as string) || "Untitled album",
      role: isOwner ? "owner" : "member",
      shareStatus: isOwner ? null : (shareStatus.get(id) ?? null),
      createdAt: p.created_at as string,
      updatedAt: p.updated_at as string,
      designTheme: (p.design_theme as string | null) ?? null,
      storyPhase: (p.story_phase as string | null) ?? null,
      hasStory: p.generated_story != null,
      shareCount: shareCounts.get(id) ?? 0,
      bookOrderCount: orderCounts.get(id) ?? 0,
      prepaid: prepaidFor(codeByProject.get(id), [...uses.values()]),
      photos: (photosByProject.get(id) ?? []).sort((a, b) => a.position - b.position),
    };
  });
  albums.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return { data: { albums }, error: null };
}

function prepaidFor(
  row: Record<string, unknown> | undefined,
  uses: Array<Record<string, unknown>>,
): AdminAlbumPrepaid | null {
  if (!row) return null;
  const mine = uses.filter((u) => u.code_id === row.id);
  const bindingId = row.binding_id as string;
  const includedPages = (row.included_pages as number) ?? 0;
  const pagesUsed = (row.pages_used as number) ?? 0;
  return {
    codeId: row.id as string,
    code: row.code as string,
    source: row.source === "package" ? "package" : "admin",
    status: row.status === "void" ? "void" : "active",
    bindingId,
    bindingLabel: BOOK_BINDINGS[bindingId as BookBindingId]?.shortLabel ?? bindingId,
    includedPages,
    pagesUsed,
    includedNow: mine.length,
    slotsRemaining: Math.max(includedPages - pagesUsed, 0),
    heldByDeleted: Math.max(pagesUsed - mine.length, 0),
    maxIncluded: maxIncludedPages(bindingId, row.backs_included === true),
    grantedExtra: mine.filter((u) => u.granted_extra === true).length,
    priceCents: (row.package_price_cents as number | null) ?? null,
    paidWith: (row.paid_with as string | null) ?? null,
    bookOrderId: (row.book_order_id as string | null) ?? null,
    refundedAt: (row.refunded_at as string | null) ?? null,
  };
}

const SET_PAGE_ERRORS: Array<[RegExp, string, string]> = [
  [/photo not found/i, "That photo isn't in the album any more.", "NOT_FOUND"],
  [/no active package/i, "This album has no active pre-paid book.", "INVALID"],
  [/book already ordered/i, "This book has already been ordered, so its pages can't change.", "INVALID"],
];

/**
 * An admin includes a page in the album's pre-paid book, or takes it out. Including fills a free
 * slot, or grows the book by one page when it is full; nothing is charged (admin_set_package_page,
 * migration 0051).
 */
export async function setPackagePage(
  adminId: string,
  photoId: string,
  include: boolean,
): Promise<ApiResult<{ included: boolean; changed: boolean }>> {
  const { data, error } = await getSupabaseAdmin().rpc("admin_set_package_page", {
    p_photo_id: photoId,
    p_include: include,
    p_admin_id: adminId,
  });
  if (error) {
    const known = SET_PAGE_ERRORS.find(([re]) => re.test(error.message));
    return { data: null, error: known ? { message: known[1], code: known[2] } : { message: error.message } };
  }
  const r = (data ?? {}) as { included?: boolean; changed?: boolean; grewBook?: boolean; shrankBook?: boolean };
  log("info", include ? "Admin included a page in a pre-paid book" : "Admin took a page out of a pre-paid book", {
    adminId,
    photoId,
    grewBook: r.grewBook ?? false,
    shrankBook: r.shrankBook ?? false,
  });
  return { data: { included: r.included === include, changed: r.changed === true }, error: null };
}

/** The most pages the book's binding holds, in pages the customer arranges (blank backs halve it). */
function maxIncludedPages(bindingId: string, blankBacks: boolean): number {
  const spec = BOOK_BINDINGS[bindingId as BookBindingId];
  if (!spec) return 200;
  return withBlankBacks(spec, blankBacks).maxPages;
}

const SLOT_EVENTS_PAGE = 50;

/** A pre-paid book's slot history, newest first (purchase_code_slot_events, migration 0063). */
export async function getPackageSlotEvents(
  codeId: string,
  before: string | null,
): Promise<ApiResult<PackageSlotEventsPage>> {
  const db = getSupabaseAdmin();
  let query = db
    .from("purchase_code_slot_events")
    .select("id, occurred_at, kind, photo_id, photo_label, used_delta, included_delta, used_after, included_after, actor_id, reason, metadata")
    .eq("code_id", codeId)
    .order("occurred_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(SLOT_EVENTS_PAGE + 1);
  if (before) query = query.lt("occurred_at", before);
  const { data, error } = await query;
  if (error) return { data: null, error: { message: error.message } };
  const rows = data ?? [];
  const page = rows.slice(0, SLOT_EVENTS_PAGE);

  const actorIds = [...new Set(page.map((r) => r.actor_id as string | null).filter((id): id is string => !!id))];
  const names = new Map<string, string>();
  if (actorIds.length) {
    const { data: people } = await db.from("profiles").select("id, display_name").in("id", actorIds);
    for (const p of people ?? []) if (p.display_name) names.set(p.id as string, p.display_name as string);
  }

  const events: PackageSlotEvent[] = page.map((r) => {
    const actorId = (r.actor_id as string | null) ?? null;
    const meta = (r.metadata ?? {}) as Record<string, unknown>;
    return {
      id: r.id as string,
      occurredAt: r.occurred_at as string,
      kind: r.kind as string,
      photoId: (r.photo_id as string | null) ?? null,
      photoLabel: (r.photo_label as string | null) ?? null,
      usedDelta: (r.used_delta as number) ?? 0,
      includedDelta: (r.included_delta as number) ?? 0,
      usedAfter: (r.used_after as number | null) ?? null,
      includedAfter: (r.included_after as number | null) ?? null,
      actorName: actorId ? (names.get(actorId) ?? "Staff") : null,
      reason: (r.reason as string | null) ?? null,
      backfill: meta.backfill === true,
      detail: r.kind === "admin_binding_change" ? bindingChangeDetail(meta) : null,
    };
  });
  const nextBefore = rows.length > SLOT_EVENTS_PAGE ? (page[page.length - 1]?.occurred_at as string) : null;
  return { data: { events, nextBefore }, error: null };
}

const ADJUST_ERRORS: Array<[RegExp, string]> = [
  [/code not found/i, "NOT_FOUND"],
  [/code is not active|book already ordered|reason|amount must|only \d+|holds at most|nothing to recount|unknown action/i, "INVALID"],
];

/** Plain-English versions of the database's refusals. */
function adjustErrorMessage(message: string): string {
  if (/code is not active/i.test(message)) return "This pre-paid book isn't active, so its slots can't change.";
  if (/book already ordered/i.test(message)) return "This book has already been ordered, so its slots can't change.";
  if (/reason required/i.test(message)) return "Add a reason. It's saved in the slot history.";
  if (/nothing to recount/i.test(message)) return "Nothing to recount: no used slots are held by deleted pages.";
  const held = /only (\d+) used slots are held by deleted pages/i.exec(message);
  if (held) return `Only ${held[1]} used ${held[1] === "1" ? "slot is" : "slots are"} held by deleted pages, so that's the most you can give back.`;
  const unused = /only (\d+) slots are unused/i.exec(message);
  if (unused) return `Only ${unused[1]} ${unused[1] === "1" ? "slot is" : "slots are"} unused.`;
  const max = /holds at most (\d+) pages/i.exec(message);
  if (max) return `This binding holds at most ${max[1]} pages.`;
  return message;
}

/**
 * An admin adjusts a pre-paid book's slots: give back or take away used slots, add or remove
 * slots in the book, or recount used slots to the pages in the book now. The database checks the
 * limits and logs it with the admin and reason (admin_adjust_package_slots, migration 0063).
 */
export async function adjustPackageSlots(
  adminId: string,
  codeId: string,
  action: PackageSlotAction,
  amount: number | null,
  reason: string,
): Promise<ApiResult<PackageSlotsResult>> {
  const db = getSupabaseAdmin();
  const { data: code, error: codeErr } = await db
    .from("purchase_codes")
    .select("binding_id, backs_included")
    .eq("id", codeId)
    .maybeSingle();
  if (codeErr) return { data: null, error: { message: codeErr.message } };
  if (!code) return { data: null, error: { message: "That pre-paid book wasn't found.", code: "NOT_FOUND" } };

  const { data, error } = await db.rpc("admin_adjust_package_slots", {
    p_code_id: codeId,
    p_action: action,
    p_amount: action === "recount" ? null : amount,
    p_reason: reason,
    p_admin_id: adminId,
    p_max_included: maxIncludedPages(code.binding_id as string, code.backs_included === true),
  });
  if (error) {
    const known = ADJUST_ERRORS.find(([re]) => re.test(error.message));
    return { data: null, error: { message: adjustErrorMessage(error.message), code: known?.[1] } };
  }
  const r = (data ?? {}) as Partial<PackageSlotsResult>;
  log("info", "Admin adjusted pre-paid book slots", { adminId, codeId, action, amount, result: r });
  return {
    data: {
      includedPages: r.includedPages ?? 0,
      pagesUsed: r.pagesUsed ?? 0,
      pagesInBook: r.pagesInBook ?? 0,
      remaining: r.remaining ?? 0,
    },
    error: null,
  };
}

/** Printing price (our price, before shipping and tax) of a package's pages in a binding. */
async function packagePrintCents(
  code: { included_pages: number; backs_included: boolean; shipping_level: string | null },
  bindingId: BookBindingId,
): Promise<{ cents: number | null; pageCount: number }> {
  const pageCount = coveredPrintPages({ includedPages: code.included_pages, bindingId, backsIncluded: code.backs_included });
  const priced = await pricePrintOrder({ bindingId, pageCount, shippingLevel: code.shipping_level ?? "MAIL" });
  if (priced.error) {
    log("error", "packagePrintCents: pricing failed", { bindingId, pageCount, error: priced.error.message });
    return { cents: null, pageCount };
  }
  return { cents: priced.data.price.printPriceCents, pageCount };
}

async function loadPackage(codeId: string) {
  const { data, error } = await getSupabaseAdmin()
    .from("purchase_codes")
    .select("id, source, status, binding_id, included_pages, backs_included, shipping_level, book_order_id, refunded_at, redeemed_by, project_id, binding_credit_cents")
    .eq("id", codeId)
    .maybeSingle();
  if (error) return { data: null, error: { message: error.message } };
  if (!data || data.source !== "package") {
    return { data: null, error: { message: "That pre-paid book wasn't found.", code: "NOT_FOUND" } };
  }
  return { data, error: null };
}

/**
 * The bindings a pre-paid book could move to, each priced for this package's pages, so the admin
 * sees what the change credits the package before saving it.
 */
export async function quotePackageBinding(codeId: string): Promise<ApiResult<PackageBindingQuote>> {
  const loaded = await loadPackage(codeId);
  if (loaded.error) return { data: null, error: loaded.error };
  const code = loaded.data;
  const current = code.binding_id as BookBindingId;
  const base = {
    included_pages: code.included_pages as number,
    backs_included: code.backs_included === true,
    shipping_level: (code.shipping_level as string | null) ?? null,
  };
  const ids = Object.keys(BOOK_BINDINGS) as BookBindingId[];
  const priced = await Promise.all(ids.map((id) => packagePrintCents(base, id)));
  const options: PackageBindingOption[] = ids.map((id, i) => {
    const maxIncluded = maxIncludedPages(id, base.backs_included);
    return {
      bindingId: id,
      label: BOOK_BINDINGS[id].shortLabel,
      printCents: priced[i].cents,
      pageCount: priced[i].pageCount,
      fits: base.included_pages <= maxIncluded,
      maxIncluded,
    };
  });
  return {
    data: {
      currentBindingId: current,
      currentPrintCents: options.find((o) => o.bindingId === current)?.printCents ?? null,
      options,
      bindingCreditCents: Number(code.binding_credit_cents) || 0,
    },
    error: null,
  };
}

const BINDING_ERRORS: Array<[RegExp, string, string]> = [
  [/code not found/i, "That pre-paid book wasn't found.", "NOT_FOUND"],
  [/not a package/i, "Only a pre-paid book package can change binding.", "INVALID"],
  [/code is not active/i, "This pre-paid book isn't active, so its binding can't change.", "INVALID"],
  [/book already ordered/i, "This book has already been ordered, so its binding can't change.", "INVALID"],
  [/package refunded/i, "This package was canceled and refunded, so its binding can't change.", "INVALID"],
  [/same binding/i, "The book is already in that binding.", "INVALID"],
  [/reason required/i, "Add a reason. It's saved with the change and shown to the customer.", "INVALID"],
  [/holds at most/i, "The book has more slots than that binding can hold.", "INVALID"],
];

/**
 * An admin moves a pre-paid book to another binding. Nothing is charged: the package pays for
 * printing the new binding in full, and when that costs more, the difference is credited to the
 * package only (admin_change_package_binding, migration 0067). The customer is emailed if asked.
 */
export async function changePackageBinding(input: {
  adminId: string;
  codeId: string;
  toBindingId: BookBindingId;
  reason: string;
  notify: boolean;
}): Promise<ApiResult<PackageBindingChangeResult>> {
  const loaded = await loadPackage(input.codeId);
  if (loaded.error) return { data: null, error: loaded.error };
  const code = loaded.data;
  const from = code.binding_id as BookBindingId;
  const base = {
    included_pages: code.included_pages as number,
    backs_included: code.backs_included === true,
    shipping_level: (code.shipping_level as string | null) ?? null,
  };
  // Priced on the server, never taken from the form: the credit is what the books record.
  const [fromPrice, toPrice] = await Promise.all([packagePrintCents(base, from), packagePrintCents(base, input.toBindingId)]);
  if (fromPrice.cents == null || toPrice.cents == null) {
    return {
      data: null,
      error: { message: "The printer didn't return a price right now, so the change wasn't made. Try again in a moment.", code: "QUOTE_UNAVAILABLE" },
    };
  }

  const db = getSupabaseAdmin();
  const { data, error } = await db.rpc("admin_change_package_binding", {
    p_code_id: input.codeId,
    p_to_binding_id: input.toBindingId,
    p_from_print_cents: fromPrice.cents,
    p_to_print_cents: toPrice.cents,
    p_page_count: toPrice.pageCount,
    p_reason: input.reason,
    p_admin_id: input.adminId,
    p_notify: input.notify,
    p_max_included: maxIncludedPages(input.toBindingId, base.backs_included),
  });
  if (error) {
    const known = BINDING_ERRORS.find(([re]) => re.test(error.message));
    return { data: null, error: known ? { message: known[1], code: known[2] } : { message: error.message } };
  }
  const r = (data ?? {}) as { changeId?: string; creditCents?: number; userId?: string | null; projectId?: string | null };
  const creditCents = r.creditCents ?? 0;
  log("info", "Admin changed a pre-paid book's binding", {
    adminId: input.adminId,
    codeId: input.codeId,
    from,
    to: input.toBindingId,
    fromPrintCents: fromPrice.cents,
    toPrintCents: toPrice.cents,
    creditCents,
  });

  // A failed send never undoes the change; the row records whether the customer was told.
  let emailSent = false;
  if (input.notify && r.userId) {
    try {
      const [{ data: auth }, { data: album }] = await Promise.all([
        getSupabaseAuth().auth.admin.getUserById(r.userId),
        r.projectId
          ? db.from("library_projects").select("name").eq("id", r.projectId).maybeSingle()
          : Promise.resolve({ data: null }),
      ]);
      const to = auth.user?.email?.trim();
      if (to) {
        const origin = clientOrigin();
        emailSent = await sendEmail(
          packageBindingChangedEmail({
            to,
            albumName: ((album as { name?: string } | null)?.name ?? "").trim() || "My book",
            fromLabel: BOOK_BINDINGS[from].shortLabel,
            toLabel: BOOK_BINDINGS[input.toBindingId].shortLabel,
            creditCents,
            reason: input.reason,
            bookUrl: r.projectId
              ? `${origin}/studio?${new URLSearchParams({ album: r.projectId, book: "open" }).toString()}`
              : `${origin}/studio`,
          }),
        );
      }
    } catch (e) {
      log("error", "package binding email failed", { codeId: input.codeId, error: String(e) });
    }
  }
  if (r.changeId && input.notify && !emailSent) {
    await db.from("purchase_code_binding_changes").update({ customer_notified: false }).eq("id", r.changeId);
  }

  return { data: { fromBindingId: from, toBindingId: input.toBindingId, creditCents, emailSent }, error: null };
}

function bindingChangeDetail(meta: Record<string, unknown>): string {
  const label = (id: unknown) => BOOK_BINDINGS[id as BookBindingId]?.shortLabel ?? String(id ?? "?");
  const credit = Number(meta.creditCents) || 0;
  const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(credit / 100);
  return `${label(meta.fromBindingId)} → ${label(meta.toBindingId)} · ${credit > 0 ? `${money} credit toward the package` : "no credit"}`;
}
