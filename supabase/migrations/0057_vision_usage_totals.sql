-- Exact AI usage totals for the admin AI usage page (/admin/vision-costs).
--
-- The page used to add up raw vision_usage_events rows in the app, but the API returns at most
-- 1,000 rows per request, so "30 days" and "All time" stopped at 1,000 calls. This adds them up
-- in the database and returns a few dozen rows:
--   bucket 'today' | '7d' | '30d' | 'all', one row per operation: calls, errors, tokens and cost
--     since p_today / p_since7 / p_since30 / ever;
--   bucket 'day:YYYY-MM-DD' (operation null), one row per UTC day from p_day_from: calls, errors, cost.
-- p_exclude leaves out those accounts' calls and errors (staff, when the admin hides them); guest
-- calls (no user_id) are always counted.

create or replace function public.admin_vision_usage_totals(
  p_today    timestamptz,
  p_since7   timestamptz,
  p_since30  timestamptz,
  p_day_from timestamptz,
  p_exclude  uuid[] default null
)
returns table (
  bucket          text,
  operation       text,
  calls           bigint,
  errors          bigint,
  input_tokens    bigint,
  output_tokens   bigint,
  input_cost_usd  numeric,
  output_cost_usd numeric,
  total_cost_usd  numeric
)
language sql
stable
security definer
set search_path = public
as $$
  with u as (
    select e.at, e.operation, e.input_tokens, e.output_tokens, e.input_cost_usd, e.output_cost_usd, e.total_cost_usd
      from public.vision_usage_events e
     where (e.user_id = any (p_exclude)) is not true
  ),
  x as (
    select e.at, e.operation
      from public.vision_error_events e
     where (e.user_id = any (p_exclude)) is not true
  ),
  b(bucket, since) as (
    values ('today', p_today), ('7d', p_since7), ('30d', p_since30), ('all', '-infinity'::timestamptz)
  ),
  ub as (
    select b.bucket, u.operation,
           count(*)::bigint as calls,
           coalesce(sum(u.input_tokens), 0)::bigint as input_tokens,
           coalesce(sum(u.output_tokens), 0)::bigint as output_tokens,
           coalesce(sum(u.input_cost_usd), 0) as input_cost_usd,
           coalesce(sum(u.output_cost_usd), 0) as output_cost_usd,
           coalesce(sum(u.total_cost_usd), 0) as total_cost_usd
      from b join u on u.at >= b.since
     group by 1, 2
  ),
  xb as (
    select b.bucket, x.operation, count(*)::bigint as errors
      from b join x on x.at >= b.since
     group by 1, 2
  ),
  ud as (
    select 'day:' || to_char(timezone('utc', u.at)::date, 'YYYY-MM-DD') as bucket,
           count(*)::bigint as calls,
           coalesce(sum(u.total_cost_usd), 0) as total_cost_usd
      from u
     where u.at >= p_day_from
     group by 1
  ),
  xd as (
    select 'day:' || to_char(timezone('utc', x.at)::date, 'YYYY-MM-DD') as bucket, count(*)::bigint as errors
      from x
     where x.at >= p_day_from
     group by 1
  )
  select coalesce(ub.bucket, xb.bucket), coalesce(ub.operation, xb.operation),
         coalesce(ub.calls, 0), coalesce(xb.errors, 0),
         coalesce(ub.input_tokens, 0), coalesce(ub.output_tokens, 0),
         coalesce(ub.input_cost_usd, 0), coalesce(ub.output_cost_usd, 0), coalesce(ub.total_cost_usd, 0)
    from ub full join xb on ub.bucket = xb.bucket and ub.operation = xb.operation
  union all
  select coalesce(ud.bucket, xd.bucket), null,
         coalesce(ud.calls, 0), coalesce(xd.errors, 0),
         0, 0, 0, 0, coalesce(ud.total_cost_usd, 0)
    from ud full join xd on ud.bucket = xd.bucket;
$$;

revoke all on function public.admin_vision_usage_totals(timestamptz, timestamptz, timestamptz, timestamptz, uuid[]) from public, anon, authenticated;
grant execute on function public.admin_vision_usage_totals(timestamptz, timestamptz, timestamptz, timestamptz, uuid[]) to service_role;
