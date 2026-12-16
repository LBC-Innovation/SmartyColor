-- Printed books: a QR code on the back cover opens the photos the book was made from.
--
-- Every printed book's back cover now says "Scan below to view the photos this book was made from"
-- over a QR code to /photos/<token>. That guest page shows the album photos behind the book's
-- coloring pages and invites the visitor to sign up; a sign-up from it carries the book owner's
-- Share with a friend tags, so grant_friend_signup_credit (0040) credits both accounts as usual.
--
-- One row per order, made when the print files are built (before payment), so the token printed on
-- the cover never changes. photo_ids lists the library photos in book order; the page reads the live
-- photos, so a photo its owner deletes from the album disappears from the page too. Nothing is
-- copied into storage. revoked_at lets the owner turn the page off; the QR code then shows a note.

create table if not exists public.book_photo_links (
  id         uuid primary key default gen_random_uuid(),
  token      text not null unique check (char_length(token) >= 22),
  order_id   uuid not null references public.book_orders (id) on delete cascade,
  user_id    uuid references auth.users (id) on delete set null,
  photo_ids  uuid[] not null default '{}',
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.book_photo_links is
  'The photos page of one printed book order, reached through the QR code on its back cover.';

-- One link per order: the token printed on the cover must never be replaced by a second row.
create unique index if not exists book_photo_links_order_idx on public.book_photo_links (order_id);

alter table public.book_photo_links enable row level security;
revoke all on public.book_photo_links from anon, authenticated;
grant select, insert, update, delete on public.book_photo_links to service_role;
