-- Same Day Print with Walgreens (spike, NOT APPLIED until the owner approves it).
--
-- The customer buys a print-ready PDF of their book from us (this fee), then uploads it to
-- Walgreens Document Printing and pays Walgreens for printing on Walgreens' own site. We never
-- collect money for Walgreens' printing.
--
-- Changes:
--   0. print_products row 'coloring-book-walgreens-pdf' (orders reference it).
--   1. Price item `book.walgreens_local` (category digital, fixed cost): $2.50, the owner's price
--      on 2026-12-07. Edited on /admin/pricing like every other item; the option hides itself
--      whenever this item is not billable or its list price is $0.
--   2. book_orders.pickup_store: the Walgreens store the customer picked in our app (store number,
--      name, address, distance as shown). Shown on the order and in admin. Null on every other order.
--   3. purchase_local_print_book(): purchase_digital_book (0022) with this item's price, the
--      store and the cover design (book_orders.cover_design, already there since 0017; the front
--      cover image itself is stored next to the PDF at {user}/_orders/{order}-cover.jpg). Orders keep fulfillment 'digital', so downloads and My orders work unchanged; they
--      are told apart by price_sku = 'book.walgreens_local' and product_id.

insert into public.price_items
  (sku, category, name, description, cost_basis, unit_cost_cents, markup_pct, min_price_cents, free_quota, billable, ai_operation, binding_id, sort_order)
values
  ('book.walgreens_local', 'digital', 'Same Day Print with Walgreens (PDF)',
   'Print-ready PDF the customer prints at Walgreens. Walgreens charges separately for printing.',
   'fixed', 0.0000, 0, 250, 0, true, null, null, 65)
on conflict (sku) do nothing;

-- book_orders.product_id points at print_products, like the print-at-home PDF's row (0016).
-- 75 = Walgreens' wirebound sheet limit: the two covers plus up to 73 inside pages.
insert into public.print_products (id, name, pod_package_id, min_pages, max_pages)
values ('coloring-book-walgreens-pdf', 'Same Day Print with Walgreens (PDF)', 'walgreens', 3, 75)
on conflict (id) do nothing;

alter table public.book_orders
  add column if not exists pickup_store jsonb;

comment on column public.book_orders.pickup_store is
  'Walgreens store picked for Same Day Print (storeNumber, name, street, city, state, zip, distanceMiles). Null otherwise.';

create or replace function public.purchase_local_print_book(
  p_user_id uuid,
  p_order_id uuid,
  p_email text,
  p_title text,
  p_page_count integer,
  p_pages jsonb,
  p_pdf_path text,
  p_store jsonb,
  p_cover_design jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item public.price_items%rowtype;
  v_price integer;
  v_balance integer;
begin
  select * into v_item from public.price_items where sku = 'book.walgreens_local';
  if not found or v_item.list_price_cents is null then
    raise exception 'price not configured for book.walgreens_local';
  end if;
  -- Hidden in the app while not billable or $0; refuse here too, so it is never given away by accident.
  if not v_item.billable or v_item.list_price_cents <= 0 then
    raise exception 'book.walgreens_local is not on sale';
  end if;
  v_price := v_item.list_price_cents;
  if p_page_count < 1 then
    raise exception 'page count must be positive';
  end if;
  if p_store is null or jsonb_typeof(p_store) <> 'object' then
    raise exception 'pickup store required';
  end if;

  select credits_balance into v_balance
  from public.profiles
  where id = p_user_id
  for update;
  if not found then
    raise exception 'profile not found';
  end if;

  if v_balance < v_price then
    raise exception 'insufficient credits';
  end if;

  v_balance := v_balance - v_price;
  update public.profiles set credits_balance = v_balance where id = p_user_id;

  insert into public.book_orders (
    id, user_id, product_id, project_title, page_count, status, payment_method,
    total_cents, subtotal_cents, credits_applied, contact_email, fulfillment, digital_pages,
    digital_pdf_path, paid_at, price_sku, pickup_store, cover_design
  )
  values (
    p_order_id, p_user_id, 'coloring-book-walgreens-pdf', p_title, p_page_count,
    'paid', 'credits', v_price, v_price, v_price, p_email, 'digital', p_pages,
    p_pdf_path, now(), 'book.walgreens_local', p_store, p_cover_design
  );

  insert into public.credit_ledger (
    user_id, delta, balance_after, reason, reference_type, reference_id, note, price_sku, cogs_cents
  )
  values (
    p_user_id, -v_price, v_balance, 'digital_book_payment',
    'book_order', p_order_id, 'Same Day Print with Walgreens', 'book.walgreens_local', v_item.unit_cost_cents
  );

  return jsonb_build_object(
    'orderId', p_order_id,
    'creditsBalanceCents', v_balance,
    'creditsAppliedCents', v_price
  );
end;
$$;

revoke all on function public.purchase_local_print_book(uuid, uuid, text, text, integer, jsonb, text, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.purchase_local_print_book(uuid, uuid, text, text, integer, jsonb, text, jsonb, jsonb)
  to service_role;
