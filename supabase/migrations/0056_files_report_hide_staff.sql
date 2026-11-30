-- Hide staff activity in the admin Files & storage page.
--
-- Staff are accounts holding any permission (auth.users app_metadata.permissions); the app passes
-- their ids. Each report function gets an overload with a required p_exclude uuid[] that leaves
-- out files in their folders and file log rows they own (or, with no owner, made). The existing
-- signatures stay as they are, so calls without p_exclude keep working and nothing needs dropping.
-- Item drawings under _seek/ belong to no account and are never excluded.

create or replace function public.admin_storage_summary(p_exclude uuid[])
returns table (
  kind       text,
  state      text,
  objects    bigint,
  bytes      bigint,
  gb_months  numeric,
  oldest     timestamptz,
  newest     timestamptz,
  added_30d_bytes bigint,
  added_30d_objects bigint
)
language sql
stable
security definer
set search_path = public, storage
as $$
  with obj as (
    select o.name, o.created_at,
           coalesce((o.metadata ->> 'size')::bigint, 0) as size,
           public.library_file_kind(o.name) as kind,
           split_part(o.name, '/', 1) as owner,
           split_part(o.name, '/', 3) as third
      from storage.objects o
     where o.bucket_id = 'library'
       and (split_part(o.name, '/', 1) = any (p_exclude::text[])) is not true
  ),
  referenced as (
    select storage_path as name from public.library_photos
    union
    select storage_path from public.library_sheet_revisions
  ),
  classified as (
    select obj.*,
           case
             -- Item drawings belong to the shared library, not to an account.
             when obj.kind = 'seek_item' then
               case
                 when obj.created_at > now() - interval '1 hour' then 'in_use'
                 when exists (select 1 from public.seek_items i where i.storage_path = obj.name)
                   or exists (select 1 from public.library_sheet_revisions r
                               where r.seek_check @> jsonb_build_array(jsonb_build_object('imagePath', obj.name)))
                   or exists (select 1 from public.seek_answer_keys k
                               where k.snapshot @> jsonb_build_object('items', jsonb_build_array(jsonb_build_object('imagePath', obj.name))))
                 then 'in_use' else 'orphaned'
               end
             when obj.owner !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
               or not exists (select 1 from auth.users u where u.id::text = obj.owner) then 'no_account'
             when obj.created_at > now() - interval '1 hour' then 'in_use'
             when obj.kind = 'thumbnail' then
               case when exists (select 1 from storage.objects s
                                  where s.bucket_id = 'library'
                                    and s.name = regexp_replace(obj.name, '\.(thumb|display)\.webp$', ''))
                    then 'in_use' else 'orphaned' end
             when obj.kind in ('photo', 'sheet') then
               case when exists (select 1 from referenced r where r.name = obj.name) then 'in_use' else 'orphaned' end
             when obj.kind in ('cover', 'print_pdf', 'digital_pdf') then
               case when exists (select 1 from public.book_orders b
                                  where b.id::text = regexp_replace(obj.third, '\.pdf$', ''))
                    then 'in_use' else 'orphaned' end
             -- A printed book's QR code keeps working even after the customer hides the order, so
             -- only a book order that no longer exists frees its answer files.
             when obj.kind = 'seek_answer' then
               case when exists (select 1 from public.book_orders b where b.id::text = obj.third)
                    then 'in_use' else 'orphaned' end
             else 'in_use'
           end as state
      from obj
  )
  select c.kind, c.state,
         count(*)::bigint,
         sum(c.size)::bigint,
         sum(c.size::numeric / 1e9 * extract(epoch from (now() - coalesce(c.created_at, now()))) / (30.4375 * 86400)),
         min(c.created_at), max(c.created_at),
         coalesce(sum(c.size) filter (where c.created_at >= now() - interval '30 days'), 0)::bigint,
         count(*) filter (where c.created_at >= now() - interval '30 days')::bigint
    from classified c
   group by 1, 2;
$$;

create or replace function public.admin_storage_largest(p_limit integer, p_exclude uuid[])
returns table (name text, kind text, owner_id uuid, bytes bigint, created_at timestamptz)
language sql
stable
security definer
set search_path = public, storage
as $$
  select o.name,
         public.library_file_kind(o.name),
         case when split_part(o.name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(o.name, '/', 1)::uuid end,
         coalesce((o.metadata ->> 'size')::bigint, 0),
         o.created_at
    from storage.objects o
   where o.bucket_id = 'library'
     and (split_part(o.name, '/', 1) = any (p_exclude::text[])) is not true
   order by coalesce((o.metadata ->> 'size')::bigint, 0) desc
   limit greatest(least(p_limit, 100), 1);
$$;

create or replace function public.admin_file_events(
  p_from           timestamptz,
  p_limit          integer,
  p_include_thumbs boolean,
  p_exclude        uuid[]
)
returns table (
  id           uuid,
  occurred_at  timestamptz,
  action       text,
  kind         text,
  source       text,
  outcome      text,
  owner_id     uuid,
  actor_id     uuid,
  file_count   integer,
  photo_count  integer,
  bytes        bigint,
  storage_path text,
  duration_ms  integer,
  error        text
)
language sql
stable
security definer
set search_path = public, storage
as $$
  select e.id, e.occurred_at, e.action, e.kind, e.source,
         case
           when e.outcome <> 'pending' then e.outcome
           when o.id is not null then 'success'
           when e.occurred_at < now() - interval '1 hour' then 'abandoned'
           else 'pending'
         end,
         e.owner_id, e.actor_id, e.file_count, e.photo_count,
         coalesce(e.bytes, (o.metadata ->> 'size')::bigint),
         e.storage_path, e.duration_ms, e.error
    from public.file_events e
    left join storage.objects o
      on e.outcome = 'pending' and o.bucket_id = 'library' and o.name = e.storage_path
   where (p_from is null or e.occurred_at >= p_from)
     and (p_include_thumbs or e.kind <> 'thumbnail')
     and (coalesce(e.owner_id, e.actor_id) = any (p_exclude)) is not true
   order by e.occurred_at desc
   limit greatest(least(p_limit, 5000), 1);
$$;

create or replace function public.admin_file_event_totals(p_from timestamptz, p_exclude uuid[])
returns table (
  action      text,
  kind        text,
  source      text,
  outcome     text,
  events      bigint,
  files       bigint,
  photos      bigint,
  bytes       bigint,
  avg_ms      numeric,
  p95_ms      numeric
)
language sql
stable
security definer
set search_path = public, storage
as $$
  with ev as (
    select e.*,
           case
             when e.outcome <> 'pending' then e.outcome
             when o.id is not null then 'success'
             when e.occurred_at < now() - interval '1 hour' then 'abandoned'
             else 'pending'
           end as resolved,
           coalesce(e.bytes, (o.metadata ->> 'size')::bigint) as size
      from public.file_events e
      left join storage.objects o
        on e.outcome = 'pending' and o.bucket_id = 'library' and o.name = e.storage_path
     where (p_from is null or e.occurred_at >= p_from)
       and (coalesce(e.owner_id, e.actor_id) = any (p_exclude)) is not true
  )
  select ev.action, ev.kind, ev.source, ev.resolved,
         count(*)::bigint,
         coalesce(sum(ev.file_count), 0)::bigint,
         coalesce(sum(ev.photo_count), 0)::bigint,
         coalesce(sum(ev.size), 0)::bigint,
         avg(ev.duration_ms)::numeric,
         percentile_cont(0.95) within group (order by ev.duration_ms)::numeric
    from ev
   group by 1, 2, 3, 4;
$$;

create or replace function public.admin_file_daily(p_days integer, p_exclude uuid[])
returns table (
  day          date,
  uploads      bigint,
  upload_bytes bigint,
  deletes      bigint,
  deleted_files bigint,
  delete_bytes bigint,
  failed       bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select (e.occurred_at at time zone 'utc')::date,
         count(*) filter (where e.action = 'upload' and e.outcome <> 'failed'),
         coalesce(sum(e.bytes) filter (where e.action = 'upload' and e.outcome <> 'failed'), 0)::bigint,
         count(*) filter (where e.action = 'delete' and e.outcome = 'success'),
         coalesce(sum(e.file_count) filter (where e.action = 'delete' and e.outcome = 'success'), 0)::bigint,
         coalesce(sum(e.bytes) filter (where e.action = 'delete' and e.outcome = 'success'), 0)::bigint,
         count(*) filter (where e.outcome = 'failed')
    from public.file_events e
   where e.occurred_at >= (now() at time zone 'utc')::date - (greatest(p_days, 1) - 1)
     and (coalesce(e.owner_id, e.actor_id) = any (p_exclude)) is not true
   group by 1;
$$;

revoke all on function public.admin_storage_summary(uuid[]) from public, anon, authenticated;
revoke all on function public.admin_storage_largest(integer, uuid[]) from public, anon, authenticated;
revoke all on function public.admin_file_events(timestamptz, integer, boolean, uuid[]) from public, anon, authenticated;
revoke all on function public.admin_file_event_totals(timestamptz, uuid[]) from public, anon, authenticated;
revoke all on function public.admin_file_daily(integer, uuid[]) from public, anon, authenticated;
grant execute on function public.admin_storage_summary(uuid[]) to service_role;
grant execute on function public.admin_storage_largest(integer, uuid[]) to service_role;
grant execute on function public.admin_file_events(timestamptz, integer, boolean, uuid[]) to service_role;
grant execute on function public.admin_file_event_totals(timestamptz, uuid[]) to service_role;
grant execute on function public.admin_file_daily(integer, uuid[]) to service_role;
