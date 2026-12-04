-- Pre-paid book slots: a history of how they were used, and admin controls to adjust them.
--
-- A package (or gift code) gives an album included_pages slots. pages_used counts the slots spent:
-- a page made with the package, or a page brought in already made, takes one. A page the package
-- made keeps its slot when it is deleted (0052), which customers don't expect. Fixing that by hand
-- (Dec 2026) took SQL in production and left no record of where the slots had gone, because the
-- deleted pages' purchase_code_photos rows cascade away with the photo.
--
--   * purchase_code_slot_events: one row per thing that changed a code's slots, or deleted a page
--     that keeps its slot. Written by triggers, so every writer is covered, including future ones.
--   * The functions that change the counters say what they are doing (slot_context) before they do
--     it; the trigger on purchase_codes reads that. A writer that doesn't is still logged, as
--     'unlabeled'. Changes in one transaction for the same kind and photo are merged into one row.
--   * admin_adjust_package_slots: give back / take away used slots, add / remove slots in the book,
--     or recount used slots to the pages in the book now. Each needs a reason and is logged with
--     the admin.
--   * Backfill: one event per page in a book today, and an opening balance for slots held by pages
--     deleted before this history began.

-- 1. The history ---------------------------------------------------------------------------------

create table if not exists public.purchase_code_slot_events (
  id             uuid primary key default gen_random_uuid(),
  code_id        uuid not null references public.purchase_codes (id) on delete cascade,
  -- Clock time, so several events in one transaction keep their order.
  occurred_at    timestamptz not null default clock_timestamp(),
  kind           text not null check (char_length(kind) between 1 and 40),
  -- No foreign key: the photo is usually gone by the time anyone reads this.
  photo_id       uuid,
  photo_label    text,
  used_delta     integer not null default 0,
  included_delta integer not null default 0,
  -- Null on backfilled rows, where the counts at the time aren't known.
  used_after     integer,
  included_after integer,
  actor_id       uuid references auth.users (id) on delete set null,
  reason         text check (reason is null or char_length(reason) <= 500),
  tx_id          bigint,
  metadata       jsonb not null default '{}'::jsonb
);

comment on table public.purchase_code_slot_events is
  'How a pre-paid book''s slots were used: page made, page brought in, made page deleted, admin changes.';

create index if not exists purchase_code_slot_events_code_idx
  on public.purchase_code_slot_events (code_id, occurred_at desc, id desc);

alter table public.purchase_code_slot_events enable row level security;
revoke all on public.purchase_code_slot_events from anon, authenticated;
-- New tables in this project don't get the service role's default grants, so grant them explicitly.
grant select, insert, update on public.purchase_code_slot_events to service_role;

-- 2. Saying what a change is --------------------------------------------------------------------

-- Transaction-local: the trigger below reads it for the next counter change in this transaction.
create or replace function public.slot_context(p_kind text, p_photo_id uuid, p_actor_id uuid, p_reason text)
returns void
language plpgsql
set search_path = public
as $$
begin
  perform set_config('app.slot_kind', coalesce(p_kind, ''), true);
  perform set_config('app.slot_photo', coalesce(p_photo_id::text, ''), true);
  perform set_config('app.slot_actor', coalesce(p_actor_id::text, ''), true);
  perform set_config('app.slot_reason', coalesce(p_reason, ''), true);
end;
$$;

revoke all on function public.slot_context(text, uuid, uuid, text) from public, anon, authenticated;

-- The photo's name: its file name while it exists, else the name an earlier event recorded.
create or replace function public.slot_photo_label(p_photo_id uuid)
returns text
language sql
stable
set search_path = public
as $$
  select coalesce(
    (select file_name from public.library_photos where id = p_photo_id),
    (select photo_label from public.purchase_code_slot_events
     where photo_id = p_photo_id and photo_label is not null
     order by occurred_at desc limit 1)
  );
$$;

revoke all on function public.slot_photo_label(uuid) from public, anon, authenticated;

-- 3. Logging every counter change ----------------------------------------------------------------

create or replace function public.purchase_code_slot_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kind text := coalesce(nullif(current_setting('app.slot_kind', true), ''), 'unlabeled');
  v_photo uuid := nullif(current_setting('app.slot_photo', true), '')::uuid;
  v_actor uuid := nullif(current_setting('app.slot_actor', true), '')::uuid;
  v_reason text := nullif(current_setting('app.slot_reason', true), '');
  v_used integer := new.pages_used - old.pages_used;
  v_included integer := new.included_pages - old.included_pages;
  v_id uuid;
begin
  if v_used = 0 and v_included = 0 then
    return new;
  end if;

  -- One action on a page that touches the counters twice (an admin taking out a brought-in page)
  -- is one row. Adjustments without a page are always their own row, each with its own reason.
  if v_photo is not null then
    select id into v_id from public.purchase_code_slot_events
    where code_id = new.id and tx_id = txid_current() and kind = v_kind and photo_id = v_photo
    order by occurred_at desc
    limit 1;
  end if;

  if v_id is not null then
    update public.purchase_code_slot_events
    set used_delta = used_delta + v_used,
        included_delta = included_delta + v_included,
        used_after = new.pages_used,
        included_after = new.included_pages
    where id = v_id;
  else
    insert into public.purchase_code_slot_events (
      code_id, kind, photo_id, photo_label, used_delta, included_delta, used_after, included_after,
      actor_id, reason, tx_id
    )
    values (
      new.id, v_kind, v_photo, case when v_photo is null then null else public.slot_photo_label(v_photo) end,
      v_used, v_included, new.pages_used, new.included_pages, v_actor, v_reason, txid_current()
    );
  end if;
  return new;
end;
$$;

revoke all on function public.purchase_code_slot_event() from public, anon, authenticated;

drop trigger if exists purchase_codes_slot_event on public.purchase_codes;
create trigger purchase_codes_slot_event
  after update of pages_used, included_pages on public.purchase_codes
  for each row execute function public.purchase_code_slot_event();

-- A page the package made, deleted: its slot stays used. Nothing changes on the code, so the
-- trigger above never sees it; this is the row that explains a full book with pages missing.
create or replace function public.library_photo_slot_deleted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.purchase_code_slot_events (
    code_id, kind, photo_id, photo_label, used_after, included_after, tx_id
  )
  select c.id, 'made_page_deleted', old.id, old.file_name, c.pages_used, c.included_pages, txid_current()
  from public.purchase_code_photos u
  join public.purchase_codes c on c.id = u.code_id
  where u.photo_id = old.id and not u.brought_in and c.status = 'active' and c.book_order_id is null;
  return old;
end;
$$;

revoke all on function public.library_photo_slot_deleted() from public, anon, authenticated;

drop trigger if exists library_photos_slot_deleted on public.library_photos;
create trigger library_photos_slot_deleted
  before delete on public.library_photos
  for each row execute function public.library_photo_slot_deleted();

-- 4. The writers say what they're doing (logic unchanged from 0037 / 0052) ------------------------

create or replace function public.purchase_code_covers(p_photo_id uuid, p_kind text, p_claim boolean default false)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_project uuid;
  v_edit_count integer;
  v_code public.purchase_codes%rowtype;
  v_use public.purchase_code_photos%rowtype;
  v_has_use boolean;
begin
  select project_id, edit_count into v_project, v_edit_count
  from public.library_photos
  where id = p_photo_id;
  if not found then
    return null;
  end if;

  if p_claim then
    select * into v_code from public.purchase_codes
    where project_id = v_project and status = 'active'
    for update;
  else
    select * into v_code from public.purchase_codes
    where project_id = v_project and status = 'active';
  end if;
  if not found then
    return null;
  end if;

  select * into v_use from public.purchase_code_photos
  where code_id = v_code.id and photo_id = p_photo_id;
  v_has_use := found;

  if p_kind = 'edit' then
    if v_has_use and v_edit_count < v_code.edits_per_page then
      return v_code.id;
    end if;
    return null;
  end if;

  if p_kind not in ('generation', 'portrait') then
    return null;
  end if;

  if v_has_use then
    if p_kind = 'generation' and v_use.generations_used >= 1 + v_use.portraits_used then
      return null;
    end if;
    if p_kind = 'portrait' and v_use.portraits_used >= v_code.portraits_per_page then
      return null;
    end if;
  elsif v_code.pages_used >= v_code.included_pages
     or (p_kind = 'portrait' and v_code.portraits_per_page = 0) then
    return null;
  end if;

  if p_claim then
    if not v_has_use then
      insert into public.purchase_code_photos (code_id, photo_id) values (v_code.id, p_photo_id);
      perform public.slot_context('claimed', p_photo_id, null, null);
      update public.purchase_codes set pages_used = pages_used + 1 where id = v_code.id;
    end if;
    update public.purchase_code_photos
    set
      generations_used = generations_used + case when p_kind = 'generation' then 1 else 0 end,
      portraits_used = portraits_used + case when p_kind = 'portrait' then 1 else 0 end
    where code_id = v_code.id and photo_id = p_photo_id;
  end if;

  return v_code.id;
end;
$$;

create or replace function public.purchase_code_release(p_photo_id uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_use public.purchase_code_photos%rowtype;
begin
  select u.* into v_use
  from public.purchase_code_photos u
  join public.purchase_codes c on c.id = u.code_id
  join public.library_photos p on p.id = u.photo_id and p.project_id = c.project_id
  where u.photo_id = p_photo_id
  for update of u;
  if not found then
    return;
  end if;

  if p_kind = 'generation' then
    v_use.generations_used := greatest(v_use.generations_used - 1, 0);
  elsif p_kind = 'portrait' then
    v_use.portraits_used := greatest(v_use.portraits_used - 1, 0);
  else
    return;
  end if;

  if v_use.generations_used = 0 and v_use.portraits_used = 0 then
    delete from public.purchase_code_photos where code_id = v_use.code_id and photo_id = p_photo_id;
    perform public.slot_context('released', p_photo_id, null, null);
    update public.purchase_codes set pages_used = greatest(pages_used - 1, 0) where id = v_use.code_id;
  else
    update public.purchase_code_photos
    set generations_used = v_use.generations_used, portraits_used = v_use.portraits_used
    where code_id = v_use.code_id and photo_id = p_photo_id;
  end if;
end;
$$;

create or replace function public.claim_brought_in_page(p_photo_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_project uuid;
  v_code public.purchase_codes%rowtype;
  v_live integer;
begin
  select project_id into v_project from public.library_photos where id = p_photo_id;
  if not found then
    return null;
  end if;

  select * into v_code from public.purchase_codes
  where project_id = v_project and status = 'active'
  for update;
  if not found or v_code.book_order_id is not null then
    return null;
  end if;

  if exists (select 1 from public.purchase_code_photos where code_id = v_code.id and photo_id = p_photo_id) then
    return null;
  end if;

  select count(*) into v_live from public.purchase_code_photos where code_id = v_code.id;
  if v_live >= v_code.included_pages then
    return null;
  end if;

  insert into public.purchase_code_photos (code_id, photo_id, generations_used, brought_in)
  values (v_code.id, p_photo_id, 1, true);
  perform public.slot_context('brought_in', p_photo_id, null, null);
  update public.purchase_codes
  set pages_used = pages_used + 1,
      pages_brought_in = pages_brought_in + 1
  where id = v_code.id;

  return v_code.id;
end;
$$;

create or replace function public.purchase_code_photo_removed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.brought_in then
    -- An admin taking the page out already said so; anything else is the photo leaving the album.
    if coalesce(current_setting('app.slot_kind', true), '') <> 'admin_exclude' then
      perform public.slot_context('brought_in_removed', old.photo_id, null, null);
    end if;
    update public.purchase_codes
    set pages_used = greatest(pages_used - 1, 0),
        pages_brought_in = greatest(pages_brought_in - 1, 0)
    where id = old.code_id;
  end if;
  return old;
end;
$$;

create or replace function public.admin_set_package_page(
  p_photo_id uuid,
  p_include boolean,
  p_admin_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_project uuid;
  v_code public.purchase_codes%rowtype;
  v_use public.purchase_code_photos%rowtype;
  v_live integer;
  v_has_page boolean;
  v_extra boolean;
begin
  select project_id into v_project from public.library_photos where id = p_photo_id;
  if not found then
    raise exception 'photo not found';
  end if;

  select * into v_code from public.purchase_codes
  where project_id = v_project and status = 'active'
  for update;
  if not found then
    raise exception 'no active package';
  end if;
  if v_code.book_order_id is not null then
    raise exception 'book already ordered';
  end if;

  select * into v_use from public.purchase_code_photos
  where code_id = v_code.id and photo_id = p_photo_id
  for update;

  if p_include then
    if found then
      return jsonb_build_object('included', true, 'changed', false);
    end if;

    select count(*) into v_live from public.purchase_code_photos where code_id = v_code.id;
    v_extra := v_live >= v_code.included_pages;
    v_has_page := exists (
      select 1 from public.library_sheet_revisions where photo_id = p_photo_id and kind <> 'photo'
    );

    insert into public.purchase_code_photos (
      code_id, photo_id, generations_used, brought_in, granted_by, granted_extra
    )
    values (v_code.id, p_photo_id, case when v_has_page then 1 else 0 end, true, p_admin_id, v_extra);

    perform public.slot_context('admin_include', p_photo_id, p_admin_id, null);
    update public.purchase_codes
    set included_pages = included_pages + case when v_extra then 1 else 0 end,
        pages_used = pages_used + 1,
        pages_brought_in = pages_brought_in + 1
    where id = v_code.id;

    return jsonb_build_object('included', true, 'changed', true, 'grewBook', v_extra);
  end if;

  if not found then
    return jsonb_build_object('included', false, 'changed', false);
  end if;

  perform public.slot_context('admin_exclude', p_photo_id, p_admin_id, null);
  -- The trigger gives a brought-in page's slot back; a page the package made gives its slot back
  -- here, because an admin chose to.
  delete from public.purchase_code_photos where code_id = v_code.id and photo_id = p_photo_id;

  update public.purchase_codes
  set included_pages = case when v_use.granted_extra then greatest(included_pages - 1, 1) else included_pages end,
      pages_used = case when v_use.brought_in then pages_used else greatest(pages_used - 1, pages_brought_in) end
  where id = v_code.id;

  return jsonb_build_object('included', false, 'changed', true, 'shrankBook', v_use.granted_extra);
end;
$$;

-- 5. Admin adjustments ---------------------------------------------------------------------------

-- give_back:    pages_used - n, down to the pages in the book now (slots held by deleted pages).
-- take_away:    pages_used + n, up to the slots in the book.
-- add_slots:    included_pages + n, up to p_max_included (the binding's page limit, from the server).
-- remove_slots: included_pages - n, never below the slots already used (or 1).
-- recount:      pages_used = the pages in the book now: every slot held by a deleted page comes back.
-- Refused once the book is ordered or the code isn't active. The reason is required.
create or replace function public.admin_adjust_package_slots(
  p_code_id uuid,
  p_action text,
  p_amount integer,
  p_reason text,
  p_admin_id uuid,
  p_max_included integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code public.purchase_codes%rowtype;
  v_live integer;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_used integer;
  v_included integer;
  v_kind text;
begin
  select * into v_code from public.purchase_codes where id = p_code_id for update;
  if not found then
    raise exception 'code not found';
  end if;
  if v_code.status <> 'active' then
    raise exception 'code is not active';
  end if;
  if v_code.book_order_id is not null then
    raise exception 'book already ordered';
  end if;
  if v_reason = '' then
    raise exception 'reason required';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'reason too long';
  end if;
  if p_action <> 'recount' and (p_amount is null or p_amount < 1 or p_amount > 50) then
    raise exception 'amount must be 1 to 50';
  end if;

  select count(*) into v_live from public.purchase_code_photos where code_id = v_code.id;
  v_used := v_code.pages_used;
  v_included := v_code.included_pages;

  if p_action = 'give_back' then
    v_used := v_code.pages_used - p_amount;
    if v_used < v_live then
      raise exception 'only % used slots are held by deleted pages', greatest(v_code.pages_used - v_live, 0);
    end if;
    v_kind := 'admin_adjust_used';
  elsif p_action = 'take_away' then
    v_used := v_code.pages_used + p_amount;
    if v_used > v_code.included_pages then
      raise exception 'only % slots are unused', greatest(v_code.included_pages - v_code.pages_used, 0);
    end if;
    v_kind := 'admin_adjust_used';
  elsif p_action = 'add_slots' then
    v_included := v_code.included_pages + p_amount;
    if p_max_included is not null and v_included > p_max_included then
      raise exception 'the book holds at most % pages', p_max_included;
    end if;
    v_kind := 'admin_adjust_included';
  elsif p_action = 'remove_slots' then
    v_included := v_code.included_pages - p_amount;
    if v_included < greatest(v_code.pages_used, v_live, 1) then
      raise exception 'only % slots are unused', greatest(v_code.included_pages - greatest(v_code.pages_used, v_live, 1), 0);
    end if;
    v_kind := 'admin_adjust_included';
  elsif p_action = 'recount' then
    if v_code.pages_used = v_live then
      raise exception 'nothing to recount';
    end if;
    v_used := v_live;
    v_kind := 'admin_recount';
  else
    raise exception 'unknown action';
  end if;

  perform public.slot_context(v_kind, null, p_admin_id, v_reason);
  update public.purchase_codes
  set pages_used = v_used, included_pages = v_included, updated_at = now()
  where id = v_code.id;

  return jsonb_build_object(
    'includedPages', v_included,
    'pagesUsed', v_used,
    'pagesInBook', v_live,
    'remaining', greatest(v_included - v_used, 0)
  );
end;
$$;

revoke all on function public.admin_adjust_package_slots(uuid, text, integer, text, uuid, integer) from public, anon, authenticated;
grant execute on function public.admin_adjust_package_slots(uuid, text, integer, text, uuid, integer) to service_role;

-- 6. Backfill ------------------------------------------------------------------------------------

-- Every page in a book today, dated when it took its slot.
insert into public.purchase_code_slot_events (
  code_id, occurred_at, kind, photo_id, photo_label, used_delta, included_delta, actor_id, metadata
)
select
  u.code_id,
  u.created_at,
  case when u.granted_by is not null then 'admin_include' when u.brought_in then 'brought_in' else 'claimed' end,
  u.photo_id,
  p.file_name,
  1,
  case when u.granted_extra then 1 else 0 end,
  u.granted_by,
  '{"backfill": true}'::jsonb
from public.purchase_code_photos u
left join public.library_photos p on p.id = u.photo_id
where not exists (select 1 from public.purchase_code_slot_events e where e.metadata ? 'backfill');

-- Slots held by pages deleted before this history began.
insert into public.purchase_code_slot_events (
  code_id, occurred_at, kind, used_delta, used_after, included_after, metadata
)
select c.id, now(), 'opening_balance', c.pages_used - live.n, c.pages_used, c.included_pages,
  jsonb_build_object('backfill', true, 'pagesInBook', live.n)
from public.purchase_codes c
join (
  select c2.id, count(u.photo_id)::integer as n
  from public.purchase_codes c2
  left join public.purchase_code_photos u on u.code_id = c2.id
  group by c2.id
) live on live.id = c.id
where c.pages_used > live.n
  and not exists (
    select 1 from public.purchase_code_slot_events e where e.code_id = c.id and e.kind = 'opening_balance'
  );
