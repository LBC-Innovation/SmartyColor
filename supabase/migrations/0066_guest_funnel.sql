-- Guest funnel: the steps a visitor without an account takes, from landing on a page to making a
-- coloring page and signing up. site_visits (0059) says that a visit happened; this says how far
-- it got, so the admin Guests page can show where guests stop.
--
-- visitor_id is a random id the browser keeps in local storage (one per device and browser);
-- session_id is a random id per tab session. Neither is tied to a person. ip is the same key as
-- site_visits and the guest limits, so a funnel visitor can be matched to its visit. user_id is set
-- only on the signed_up step, which links the guest's earlier steps to the new account.
--
-- detail holds a few fixed keys checked by the server (scroll depth, seconds, a button's place,
-- a photo count, an exit-question answer id). Never photos, file names, names or free text.
--
-- Only the server (service role) reads and writes this table, through /api/funnel and the admin
-- reports. The guest-retention cron deletes rows older than 12 months, as /terms says.

create table if not exists public.guest_funnel_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  visitor_id uuid not null,
  session_id uuid not null,
  user_id uuid references auth.users (id) on delete cascade,
  ip text not null check (char_length(ip) between 1 and 64),
  step text not null check (step in (
    'landing_viewed', 'landing_scrolled', 'landing_left', 'cta_tapped',
    'studio_opened', 'add_photos_opened', 'photos_staged', 'photos_added',
    'generation_started', 'generation_done', 'generation_failed', 'guest_limit_shown',
    'signup_viewed', 'signed_up', 'exit_shown', 'exit_answer'
  )),
  path text check (path is null or char_length(path) <= 120),
  detail jsonb check (detail is null or (jsonb_typeof(detail) = 'object' and pg_column_size(detail) <= 512)),
  device text check (device is null or device in ('mobile', 'tablet', 'desktop')),
  acq_channel text,
  acq_source text,
  acq_campaign text
);

create index if not exists guest_funnel_events_at_idx on public.guest_funnel_events (at);
create index if not exists guest_funnel_events_visitor_at_idx on public.guest_funnel_events (visitor_id, at);

comment on table public.guest_funnel_events is
  'Steps guests take (landing, studio, add photos, page made, sign-up, exit question). Random browser ids, no personal content. Kept 12 months.';

alter table public.guest_funnel_events enable row level security;
revoke all on public.guest_funnel_events from anon, authenticated;
-- New tables in this project don't get the service role's default grants, so grant them explicitly.
grant select, insert, delete on public.guest_funnel_events to service_role;

-- Records a batch of steps for one visitor. p_events is a JSON array of
-- { step, path, detail } already checked by the server. Returns how many rows were written.
-- At most 300 rows per visitor per hour, so a stuck loop or a hand-made request can't fill the table.
create or replace function public.record_guest_funnel_events(
  p_visitor_id uuid,
  p_session_id uuid,
  p_user_id uuid,
  p_ip text,
  p_device text,
  p_channel text,
  p_source text,
  p_campaign text,
  p_events jsonb
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  recent integer;
  room integer;
  written integer;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' then
    return 0;
  end if;
  select count(*) into recent
    from public.guest_funnel_events e
   where e.visitor_id = p_visitor_id
     and e.at > now() - interval '1 hour';
  room := greatest(0, 300 - recent);
  if room = 0 then
    return 0;
  end if;

  with input as (
    select x.value as ev, x.ordinality as n
      from jsonb_array_elements(p_events) with ordinality as x
     limit least(room, 30)
  ),
  ins as (
    insert into public.guest_funnel_events (
      visitor_id, session_id, user_id, ip, step, path, detail, device, acq_channel, acq_source, acq_campaign
    )
    select p_visitor_id, p_session_id,
           case when i.ev->>'step' = 'signed_up' then p_user_id else null end,
           p_ip, i.ev->>'step', nullif(i.ev->>'path', ''),
           case when jsonb_typeof(i.ev->'detail') = 'object' then i.ev->'detail' else null end,
           p_device, p_channel, p_source, p_campaign
      from input i
     order by i.n
    returning 1
  )
  select count(*)::integer into written from ins;
  return written;
end;
$$;

-- One row per funnel visitor since p_from: how it arrived, which steps it reached, how long it
-- stayed on its landing page and how far it scrolled, and its exit-question answer.
create or replace function public.admin_guest_funnel(p_from timestamptz)
returns table (
  visitor_id      uuid,
  first_at        timestamptz,
  last_at         timestamptz,
  sessions        bigint,
  ip              text,
  device          text,
  channel         text,
  source          text,
  campaign        text,
  landing_path    text,
  steps           text[],
  max_depth       integer,
  landing_seconds integer,
  exit_where      text,
  exit_answer     text,
  user_id         uuid
)
language sql
stable
security definer
set search_path = public
as $$
  select e.visitor_id,
         min(e.at),
         max(e.at),
         count(distinct e.session_id)::bigint,
         (array_agg(e.ip order by e.at))[1],
         (array_agg(e.device order by e.at))[1],
         (array_agg(e.acq_channel order by e.at))[1],
         (array_agg(e.acq_source order by e.at))[1],
         (array_agg(e.acq_campaign order by e.at))[1],
         (array_agg(e.path order by e.at) filter (where e.step = 'landing_viewed'))[1],
         array_agg(distinct e.step),
         max((e.detail->>'depth')::integer) filter (where e.step in ('landing_scrolled', 'landing_left') and e.detail->>'depth' ~ '^[0-9]{1,3}$'),
         max((e.detail->>'seconds')::integer) filter (where e.step = 'landing_left' and e.detail->>'seconds' ~ '^[0-9]{1,5}$'),
         (array_agg(e.detail->>'where' order by e.at desc) filter (where e.step = 'exit_answer'))[1],
         (array_agg(e.detail->>'answer' order by e.at desc) filter (where e.step = 'exit_answer'))[1],
         (array_agg(e.user_id order by e.at desc) filter (where e.user_id is not null))[1]
    from public.guest_funnel_events e
   where e.at >= p_from
   group by e.visitor_id;
$$;

-- Run by /api/cron/guest-retention alongside the other guest data clean-ups.
create or replace function public.delete_old_guest_funnel_events()
returns integer
language sql
security definer
set search_path = public
as $$
  with gone as (
    delete from public.guest_funnel_events where at < now() - interval '12 months' returning 1
  )
  select count(*)::integer from gone;
$$;

revoke all on function public.record_guest_funnel_events(uuid, uuid, uuid, text, text, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.admin_guest_funnel(timestamptz) from public, anon, authenticated;
revoke all on function public.delete_old_guest_funnel_events() from public, anon, authenticated;
grant execute on function public.record_guest_funnel_events(uuid, uuid, uuid, text, text, text, text, text, jsonb) to service_role;
grant execute on function public.admin_guest_funnel(timestamptz) to service_role;
grant execute on function public.delete_old_guest_funnel_events() to service_role;
