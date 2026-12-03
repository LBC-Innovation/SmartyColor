-- The sign-up gift expires.
--
-- The welcome credit (0041: welcome_free_sheets × the sheet price) must be used within
-- promo_settings.welcome_credit_days (30) days. Whatever is left is taken back out of the wallet.
--
-- Rules:
--   * The gift is spent first. "Unused" = gift − net spending since the gift (pages, edits,
--     portraits, books, packages, less their refunds), never more than the wallet balance.
--     Money moved in or out by card, admins or other promos does not count as spending.
--   * Expiry is a calendar day in US Eastern: the gift can be used through day N after the grant,
--     and welcome_credit_expires_at is midnight ET at the start of day N+1.
--   * Accounts that already had a gift when this shipped get N days from launch, not from sign-up.
--   * Only the welcome gift expires. Share with a friend credits do not.
--
-- expire_welcome_credits() runs from the daily /api/cron/welcome-expiry job. The lifecycle-emails
-- job warns the customer 5 days before and on the day (lifecycle_emails kinds below). A welcome
-- email with the gift's last day goes once, on the first sign-in after the gift (welcome_email_sent_at).

alter table public.promo_settings
  add column if not exists welcome_credit_days integer not null default 30
    check (welcome_credit_days between 1 and 365);

comment on column public.promo_settings.welcome_credit_days is
  'Days a new account has to use its sign-up gift. Whatever is left after that is taken back. Site copy quotes WELCOME_CREDIT_DAYS (src/lib/credits/types.ts): change both together.';

alter table public.profiles
  add column if not exists welcome_credit_cents integer
    check (welcome_credit_cents is null or welcome_credit_cents >= 0),
  add column if not exists welcome_credit_expires_at timestamptz,
  add column if not exists welcome_credit_expired_at timestamptz,
  add column if not exists welcome_email_sent_at timestamptz;

comment on column public.profiles.welcome_credit_cents is
  'Sign-up gift granted to this account, USD cents (null when none).';
comment on column public.profiles.welcome_credit_expires_at is
  'When the unused part of the sign-up gift is taken back (midnight US Eastern).';
comment on column public.profiles.welcome_credit_expired_at is
  'When the expiry ran for this account (set even when nothing was left to take back).';
comment on column public.profiles.welcome_email_sent_at is
  'When the welcome email (with the gift''s last day) was sent, on the first sign-in after the gift. The app claims it by setting this.';

create index if not exists profiles_welcome_credit_due_idx
  on public.profiles (welcome_credit_expires_at)
  where welcome_credit_expires_at is not null and welcome_credit_expired_at is null;

-- Midnight US Eastern at the start of the day p_days days after p_from's Eastern date + 1, i.e. the
-- gift can be used through the whole p_days-th day.
create or replace function public.welcome_credit_expiry_from(p_from timestamptz, p_days integer)
returns timestamptz
language sql
stable
set search_path = public
as $$
  select (((p_from at time zone 'America/New_York')::date + p_days + 1)::timestamp)
         at time zone 'America/New_York';
$$;

-- Same as 0041, plus the amount and expiry date of the gift.
create or replace function public.grant_welcome_credit(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
  v_settled timestamptz;
  v_sheets integer;
  v_days integer;
  v_price integer;
  v_amount integer;
begin
  select credits_balance, welcome_credit_settled_at
  into v_balance, v_settled
  from public.profiles
  where id = p_user_id
  for update;

  if not found or v_settled is not null then
    return 0;
  end if;

  select welcome_free_sheets, welcome_credit_days into v_sheets, v_days
  from public.promo_settings
  where id;

  select case when billable then list_price_cents else 0 end into v_price
  from public.price_items
  where sku = 'ai.sheet_generation';

  v_amount := coalesce(v_sheets, 0) * coalesce(v_price, 0);

  update public.profiles
  set welcome_credit_settled_at = now(),
      credits_balance = credits_balance + v_amount,
      welcome_credit_cents = case when v_amount > 0 then v_amount end,
      welcome_credit_expires_at = case
        when v_amount > 0 then public.welcome_credit_expiry_from(now(), coalesce(v_days, 30))
      end
  where id = p_user_id;

  if v_amount > 0 then
    insert into public.credit_ledger (user_id, delta, balance_after, reason, note)
    values (
      p_user_id,
      v_amount,
      v_balance + v_amount,
      'welcome_credit',
      format('“Welcome To Colorful Memories”: %s free coloring %s', v_sheets, case when v_sheets = 1 then 'page' else 'pages' end)
    );
  end if;

  return v_amount;
end;
$$;

revoke all on function public.grant_welcome_credit(uuid) from public, anon, authenticated;
grant execute on function public.grant_welcome_credit(uuid) to service_role;

-- Accounts that already have a gift: N days from today. They signed up a while ago, so they get the
-- expiry reminders but not the welcome email (marked as sent).
update public.profiles p
set welcome_credit_cents = l.delta,
    welcome_email_sent_at = now(),
    welcome_credit_expires_at = public.welcome_credit_expiry_from(
      now(), (select welcome_credit_days from public.promo_settings where id))
from (
  select distinct on (user_id) user_id, delta
  from public.credit_ledger
  where reason = 'welcome_credit' and delta > 0
  order by user_id, created_at
) l
where p.id = l.user_id
  and p.welcome_credit_cents is null;

-- What is left of the gift right now: gift − net spending since it was granted, within the balance.
create or replace function public.welcome_credit_unused(p_user_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select greatest(0, least(
    p.credits_balance,
    p.welcome_credit_cents - greatest(0, -coalesce((
      select sum(l.delta)
      from public.credit_ledger l
      where l.user_id = p.id
        and l.created_at >= coalesce(p.welcome_credit_settled_at, '-infinity'::timestamptz)
        and l.reason not in (
          'welcome_credit', 'welcome_credit_expired', 'stripe_purchase', 'admin_grant',
          'referral_credit', 'card_refund', 'card_refund_reversal'
        )
    ), 0))
  ))::integer
  from public.profiles p
  where p.id = p_user_id
    and p.welcome_credit_cents is not null
    and p.welcome_credit_expired_at is null;
$$;

revoke all on function public.welcome_credit_unused(uuid) from public, anon, authenticated;
grant execute on function public.welcome_credit_unused(uuid) to service_role;

-- Takes back what is left of every gift that is due. Returns how many accounts were processed.
create or replace function public.expire_welcome_credits()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_unused integer;
  v_balance integer;
  v_price integer;
  v_sheets integer;
  v_count integer := 0;
begin
  select case when billable then list_price_cents else 0 end into v_price
  from public.price_items
  where sku = 'ai.sheet_generation';

  for v_user in
    select id from public.profiles
    where welcome_credit_expires_at <= now()
      and welcome_credit_expired_at is null
    order by welcome_credit_expires_at
    limit 5000
  loop
    -- Lock first so spending can't slip in between the count and the debit.
    perform 1 from public.profiles where id = v_user and welcome_credit_expired_at is null for update;
    if not found then
      continue;
    end if;

    v_unused := coalesce(public.welcome_credit_unused(v_user), 0);

    if v_unused > 0 then
      update public.profiles
      set credits_balance = credits_balance - v_unused,
          welcome_credit_expired_at = now()
      where id = v_user
      returning credits_balance into v_balance;

      v_sheets := case when coalesce(v_price, 0) > 0 then round(v_unused::numeric / v_price)::integer end;
      insert into public.credit_ledger (user_id, delta, balance_after, reason, note)
      values (
        v_user,
        -v_unused,
        v_balance,
        'welcome_credit_expired',
        case
          when v_sheets is null or v_sheets < 1 then 'Unused sign-up gift expired'
          else format('Unused sign-up gift expired: %s free coloring %s', v_sheets,
                      case when v_sheets = 1 then 'page' else 'pages' end)
        end
      );
    else
      update public.profiles set welcome_credit_expired_at = now() where id = v_user;
    end if;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.expire_welcome_credits() from public, anon, authenticated;
grant execute on function public.expire_welcome_credits() to service_role;

revoke all on function public.welcome_credit_expiry_from(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.welcome_credit_expiry_from(timestamptz, integer) to service_role;

-- Accounts whose gift is about to expire and still has something left, for the reminder emails.
create or replace function public.welcome_credits_expiring(p_from timestamptz, p_to timestamptz)
returns table (user_id uuid, unused_cents integer, expires_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, public.welcome_credit_unused(p.id), p.welcome_credit_expires_at
  from public.profiles p
  where p.welcome_credit_expires_at > p_from
    and p.welcome_credit_expires_at <= p_to
    and p.welcome_credit_expired_at is null
    and coalesce(public.welcome_credit_unused(p.id), 0) > 0;
$$;

revoke all on function public.welcome_credits_expiring(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.welcome_credits_expiring(timestamptz, timestamptz) to service_role;

-- One reminder of each kind per account (ref_id = the account).
alter table public.lifecycle_emails drop constraint if exists lifecycle_emails_kind_check;
alter table public.lifecycle_emails add constraint lifecycle_emails_kind_check
  check (kind in ('unfinished_book', 'review_request', 'referral_credit',
                  'welcome_expiry_soon', 'welcome_expiry_today'));
