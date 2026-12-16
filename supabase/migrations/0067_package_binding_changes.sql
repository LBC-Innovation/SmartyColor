-- Pre-paid books: an admin changes the binding a package pays for.
--
-- A package (purchase_codes, source = 'package') pays for printing its binding_id. Support can now
-- move it to another binding without charging the customer: the package then pays for printing
-- the new binding in full. No money moves. When the new binding costs more to print than the old
-- one, the difference is a credit toward the package only (never the wallet), recorded here with
-- the admin's reason so the books can explain why that order's printing cost more than its package.
--
--   * purchase_code_binding_changes: one row per change, with both printing prices as the server
--     priced them (same page count, the package's own pages fitted to each binding) and the credit.
--   * purchase_codes.binding_credit_cents: the running total of those credits, so a package's
--     value is package_price_cents + binding_credit_cents without summing the history.
--   * admin_change_package_binding(): checks and writes all of it in one transaction, plus a line
--     in the slot history and one in the customer's account activity (amount_cents null: the
--     wallet is not touched; the credit is in metadata and the description).
--
-- A move to a cheaper binding credits nothing (the owner's rule, same as a customer's own switch).

alter table public.purchase_codes
  add column if not exists binding_credit_cents integer not null default 0 check (binding_credit_cents >= 0);

comment on column public.purchase_codes.binding_credit_cents is
  'Credit toward this package from admin binding changes to a dearer binding (never wallet money).';

create table if not exists public.purchase_code_binding_changes (
  id                uuid primary key default gen_random_uuid(),
  code_id           uuid not null references public.purchase_codes (id) on delete cascade,
  user_id           uuid references auth.users (id) on delete set null,
  occurred_at       timestamptz not null default now(),
  from_binding_id   text not null check (from_binding_id in ('saddle_stitch', 'coil_bound', 'perfect_bound')),
  to_binding_id     text not null check (to_binding_id in ('saddle_stitch', 'coil_bound', 'perfect_bound')),
  -- Printing prices (our price, before shipping and tax) when the change was made.
  from_print_cents  integer not null check (from_print_cents >= 0),
  to_print_cents    integer not null check (to_print_cents >= 0),
  page_count        integer not null check (page_count > 0),
  -- greatest(to - from, 0): what the package was credited.
  credit_cents      integer not null check (credit_cents >= 0),
  reason            text not null check (char_length(reason) between 1 and 500),
  customer_notified boolean not null default false,
  actor_id          uuid references auth.users (id) on delete set null,
  check (from_binding_id <> to_binding_id)
);

comment on table public.purchase_code_binding_changes is
  'Admin moves of a pre-paid book to another binding, with both printing prices and the package credit.';

create index if not exists purchase_code_binding_changes_code_idx
  on public.purchase_code_binding_changes (code_id, occurred_at desc);

alter table public.purchase_code_binding_changes enable row level security;
revoke all on public.purchase_code_binding_changes from anon, authenticated;
-- New tables in this project don't get the service role's default grants, so grant them explicitly.
grant select, insert, update on public.purchase_code_binding_changes to service_role;

create or replace function public.admin_change_package_binding(
  p_code_id uuid,
  p_to_binding_id text,
  p_from_print_cents integer,
  p_to_print_cents integer,
  p_page_count integer,
  p_reason text,
  p_admin_id uuid,
  p_notify boolean,
  -- The new binding's page limit for this package (the server knows the binding rules).
  p_max_included integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code public.purchase_codes%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_credit integer;
  v_change_id uuid;
  v_names jsonb := '{"saddle_stitch": "Stapled booklet", "coil_bound": "Spiral bound", "perfect_bound": "Paperback"}'::jsonb;
  v_money text;
begin
  select * into v_code from public.purchase_codes where id = p_code_id for update;
  if not found then
    raise exception 'code not found';
  end if;
  if v_code.source <> 'package' then
    raise exception 'not a package';
  end if;
  if v_code.status <> 'active' then
    raise exception 'code is not active';
  end if;
  if v_code.book_order_id is not null then
    raise exception 'book already ordered';
  end if;
  if v_code.refunded_at is not null then
    raise exception 'package refunded';
  end if;
  if p_to_binding_id not in ('saddle_stitch', 'coil_bound', 'perfect_bound') then
    raise exception 'unknown binding';
  end if;
  if p_to_binding_id = v_code.binding_id then
    raise exception 'same binding';
  end if;
  if v_reason = '' then
    raise exception 'reason required';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'reason too long';
  end if;
  if p_from_print_cents is null or p_from_print_cents < 0 or p_to_print_cents is null or p_to_print_cents < 0 then
    raise exception 'prices required';
  end if;
  if p_max_included is not null and v_code.included_pages > p_max_included then
    raise exception 'the new binding holds at most % pages', p_max_included;
  end if;

  v_credit := greatest(p_to_print_cents - p_from_print_cents, 0);

  insert into public.purchase_code_binding_changes (
    code_id, user_id, from_binding_id, to_binding_id, from_print_cents, to_print_cents,
    page_count, credit_cents, reason, customer_notified, actor_id
  )
  values (
    v_code.id, v_code.redeemed_by, v_code.binding_id, p_to_binding_id, p_from_print_cents, p_to_print_cents,
    greatest(coalesce(p_page_count, 1), 1), v_credit, v_reason, coalesce(p_notify, false), p_admin_id
  )
  returning id into v_change_id;

  update public.purchase_codes
  set binding_id = p_to_binding_id,
      binding_credit_cents = binding_credit_cents + v_credit,
      updated_at = now()
  where id = v_code.id;

  -- The slot history shows every admin change to the book; this one moves no slots.
  insert into public.purchase_code_slot_events (
    code_id, kind, used_delta, included_delta, used_after, included_after, actor_id, reason, metadata
  )
  values (
    v_code.id, 'admin_binding_change', 0, 0, v_code.pages_used, v_code.included_pages, p_admin_id, v_reason,
    jsonb_build_object(
      'fromBindingId', v_code.binding_id,
      'toBindingId', p_to_binding_id,
      'fromPrintCents', p_from_print_cents,
      'toPrintCents', p_to_print_cents,
      'creditCents', v_credit,
      'changeId', v_change_id
    )
  );

  -- The customer's account history. amount_cents stays null: the wallet was not touched.
  if v_code.redeemed_by is not null then
    v_money := '$' || to_char(v_credit / 100.0, 'FM999990.00');
    insert into public.account_activity (
      user_id, category, type, description, amount_cents, balance_after_cents, reference_type, reference_id, metadata
    )
    values (
      v_code.redeemed_by, 'orders', 'book_package_binding',
      'Book changed to ' || (v_names ->> p_to_binding_id) || ' by our team'
        || case when v_credit > 0 then ' (' || v_money || ' credit toward your book package)' else '' end
        || ': ' || v_reason,
      null, null, 'purchase_code', v_code.id,
      jsonb_build_object(
        'fromBindingId', v_code.binding_id,
        'toBindingId', p_to_binding_id,
        'packageCreditCents', v_credit,
        'reason', v_reason,
        'changeId', v_change_id
      )
    );
  end if;

  return jsonb_build_object(
    'changeId', v_change_id,
    'fromBindingId', v_code.binding_id,
    'toBindingId', p_to_binding_id,
    'creditCents', v_credit,
    'bindingCreditCents', v_code.binding_credit_cents + v_credit,
    'userId', v_code.redeemed_by,
    'projectId', v_code.project_id
  );
end;
$$;

revoke all on function public.admin_change_package_binding(uuid, text, integer, integer, integer, text, uuid, boolean, integer)
  from public, anon, authenticated;
grant execute on function public.admin_change_package_binding(uuid, text, integer, integer, integer, text, uuid, boolean, integer)
  to service_role;
