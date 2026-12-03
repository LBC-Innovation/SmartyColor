-- Site visits: one row per browser session (and again when someone signs in during it), for
-- guests and signed-in customers alike, with the address and rough location Vercel reports and
-- where the visit came from.
--
-- Before this, the admin Guests page was built only from AI cost rows (vision_usage_events), so a
-- visitor appeared there only after making a coloring page. Visitors who looked around, came from
-- an ad and left, or signed up straight away never showed. This table records the visit itself.
--
-- ip is the same key the guest limits use: an IPv4 address as is, an IPv6 address cut to its /64
-- ("v6/2001:db8:1:2"). Rows of an account go with it (on delete cascade). The guest-retention cron
-- deletes rows older than 12 months, as /terms says.
--
-- Only the server (service role) reads and writes this table, through /api/visits and the admin
-- reports.

create table if not exists public.site_visits (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  user_id uuid references auth.users (id) on delete cascade,
  ip text not null check (char_length(ip) between 1 and 64),
  geo_country text,
  geo_region text,
  geo_city text,
  geo_postal text,
  geo_latitude numeric(8, 5),
  geo_longitude numeric(8, 5),
  landing_path text check (landing_path is null or char_length(landing_path) <= 300),
  referrer text check (referrer is null or char_length(referrer) <= 120),
  acq_channel text,
  acq_source text,
  acq_campaign text,
  device text check (device is null or device in ('mobile', 'tablet', 'desktop'))
);

create index if not exists site_visits_at_idx on public.site_visits (at);
create index if not exists site_visits_ip_at_idx on public.site_visits (ip, at desc);
create index if not exists site_visits_user_at_idx on public.site_visits (user_id, at desc) where user_id is not null;

comment on table public.site_visits is
  'One row per browser session (guest or signed in): address, rough location and source. Kept 12 months.';

alter table public.site_visits enable row level security;
revoke all on public.site_visits from anon, authenticated;
-- New tables in this project don't get the service role's default grants, so grant them explicitly.
grant select, insert, delete on public.site_visits to service_role;

-- Records a visit unless the same address (and the same account, or the same lack of one) was
-- recorded in the last 30 minutes. Returns whether a row was written. The 30-minute window keeps a
-- reload, a second tab or a hand-made request loop from filling the table.
create or replace function public.record_site_visit(
  p_user_id uuid,
  p_ip text,
  p_country text,
  p_region text,
  p_city text,
  p_postal text,
  p_latitude numeric,
  p_longitude numeric,
  p_landing_path text,
  p_referrer text,
  p_channel text,
  p_source text,
  p_campaign text,
  p_device text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.site_visits v
     where v.ip = p_ip
       and v.user_id is not distinct from p_user_id
       and v.at > now() - interval '30 minutes'
  ) then
    return false;
  end if;
  insert into public.site_visits (
    user_id, ip, geo_country, geo_region, geo_city, geo_postal, geo_latitude, geo_longitude,
    landing_path, referrer, acq_channel, acq_source, acq_campaign, device
  ) values (
    p_user_id, p_ip, p_country, p_region, p_city, p_postal, p_latitude, p_longitude,
    p_landing_path, p_referrer, p_channel, p_source, p_campaign, p_device
  );
  return true;
end;
$$;

-- Visits grouped by address since p_from (all time when null). The first visit says how the
-- address first arrived; the latest says where it is now. account_id is the most recent account
-- seen on the address (ever), so a guest address that later signed up links to that customer.
create or replace function public.admin_site_visitors(p_from timestamptz default null)
returns table (
  ip            text,
  visits        bigint,
  guest_visits  bigint,
  first_at      timestamptz,
  last_at       timestamptz,
  geo_country   text,
  geo_region    text,
  geo_city      text,
  geo_postal    text,
  geo_latitude  numeric,
  geo_longitude numeric,
  device        text,
  first_channel  text,
  first_source   text,
  first_campaign text,
  first_landing  text,
  first_referrer text,
  account_id    uuid
)
language sql
stable
security definer
set search_path = public
as $$
  with v as (
    select * from public.site_visits s where p_from is null or s.at >= p_from
  ),
  agg as (
    select v.ip, count(*)::bigint as visits, count(*) filter (where v.user_id is null)::bigint as guest_visits,
           min(v.at) as first_at, max(v.at) as last_at
      from v group by v.ip
  ),
  latest as (
    select distinct on (v.ip) v.ip, v.geo_country, v.geo_region, v.geo_city, v.geo_postal,
           v.geo_latitude, v.geo_longitude, v.device
      from v order by v.ip, (v.geo_country is null), v.at desc
  ),
  first_touch as (
    select distinct on (v.ip) v.ip, v.acq_channel, v.acq_source, v.acq_campaign, v.landing_path, v.referrer
      from v order by v.ip, v.at asc
  ),
  account as (
    select distinct on (s.ip) s.ip, s.user_id
      from public.site_visits s
     where s.user_id is not null and s.ip in (select agg.ip from agg)
     order by s.ip, s.at desc
  )
  select a.ip, a.visits, a.guest_visits, a.first_at, a.last_at,
         l.geo_country, l.geo_region, l.geo_city, l.geo_postal, l.geo_latitude, l.geo_longitude, l.device,
         f.acq_channel, f.acq_source, f.acq_campaign, f.landing_path, f.referrer,
         acc.user_id
    from agg a
    left join latest l on l.ip = a.ip
    left join first_touch f on f.ip = a.ip
    left join account acc on acc.ip = a.ip;
$$;

-- Visits and distinct addresses per UTC day since p_from.
create or replace function public.admin_site_visits_daily(p_from timestamptz)
returns table (day date, visits bigint, visitors bigint, guest_visits bigint)
language sql
stable
security definer
set search_path = public
as $$
  select (s.at at time zone 'UTC')::date as day,
         count(*)::bigint,
         count(distinct s.ip)::bigint,
         count(*) filter (where s.user_id is null)::bigint
    from public.site_visits s
   where s.at >= p_from
   group by 1
   order by 1;
$$;

-- Each account's first and latest recorded visit: where they were when first seen (usually the
-- sign-up visit) and their last known address and location.
create or replace function public.admin_user_locations()
returns table (
  user_id        uuid,
  visits         bigint,
  first_at       timestamptz,
  first_ip       text,
  first_country  text,
  first_region   text,
  first_city     text,
  first_channel  text,
  first_source   text,
  first_campaign text,
  last_at        timestamptz,
  last_ip        text,
  last_country   text,
  last_region    text,
  last_city      text,
  last_postal    text,
  last_latitude  numeric,
  last_longitude numeric,
  last_device    text
)
language sql
stable
security definer
set search_path = public
as $$
  with mine as (select * from public.site_visits s where s.user_id is not null),
  counts as (select m.user_id, count(*)::bigint as visits from mine m group by m.user_id),
  first_v as (select distinct on (m.user_id) m.* from mine m order by m.user_id, m.at asc),
  last_v as (select distinct on (m.user_id) m.* from mine m order by m.user_id, m.at desc)
  select c.user_id, c.visits,
         f.at, f.ip, f.geo_country, f.geo_region, f.geo_city, f.acq_channel, f.acq_source, f.acq_campaign,
         l.at, l.ip, l.geo_country, l.geo_region, l.geo_city, l.geo_postal, l.geo_latitude, l.geo_longitude, l.device
    from counts c
    join first_v f on f.user_id = c.user_id
    join last_v l on l.user_id = c.user_id;
$$;

-- Run by /api/cron/guest-retention alongside the guest location scrub.
create or replace function public.delete_old_site_visits()
returns integer
language sql
security definer
set search_path = public
as $$
  with gone as (
    delete from public.site_visits where at < now() - interval '12 months' returning 1
  )
  select count(*)::integer from gone;
$$;

revoke all on function public.record_site_visit(uuid, text, text, text, text, text, numeric, numeric, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.admin_site_visitors(timestamptz) from public, anon, authenticated;
revoke all on function public.admin_site_visits_daily(timestamptz) from public, anon, authenticated;
revoke all on function public.admin_user_locations() from public, anon, authenticated;
revoke all on function public.delete_old_site_visits() from public, anon, authenticated;
grant execute on function public.record_site_visit(uuid, text, text, text, text, text, numeric, numeric, text, text, text, text, text, text) to service_role;
grant execute on function public.admin_site_visitors(timestamptz) to service_role;
grant execute on function public.admin_site_visits_daily(timestamptz) to service_role;
grant execute on function public.admin_user_locations() to service_role;
grant execute on function public.delete_old_site_visits() to service_role;
