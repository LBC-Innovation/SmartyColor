-- Seek & Find: an album can be a game book. Items from a shared, human-approved library are hidden
-- in its coloring pages; the book's front page lists only the items actually hidden in the pages
-- being printed, and a QR code on it opens that order's answer key.
--
--   * seek_items: the shared item library. Each item has one black-outline reference image (the
--     source of truth for how it looks), drawn once by an admin script and approved by a person.
--   * library_projects.seek_difficulty: easy | medium | challenging, null = no game. It locks
--     (seek_locked_at) when the album's first page is generated.
--   * library_photos.seek_item_ids: the items assigned to that photo's page. Stored on the photo,
--     not a version, so remakes, touch-ups and orientation changes keep the same items.
--   * library_sheet_revisions.seek_check: what the vision check found on that version.
--   * seek_answer_keys: one per placed order, frozen at placement; its token is in the QR code.
--   * vision_usage_events.feature / project_id: so the game's extra AI cost can be measured.
--
-- Only the server (service role) reads and writes the new tables.

-- 1. Shared item library -----------------------------------------------------------------------
create table if not exists public.seek_items (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  name text not null check (char_length(name) between 2 and 40),
  tags text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  -- In the private "library" bucket, under _seek/items/.
  storage_path text,
  prompt text,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.seek_items is 'Seek & Find item library shared by all books; only approved items are hidden in pages.';

create index if not exists seek_items_status_idx on public.seek_items (status);

drop trigger if exists seek_items_updated_at on public.seek_items;
create trigger seek_items_updated_at
  before update on public.seek_items
  for each row execute function public.set_updated_at();

alter table public.seek_items enable row level security;
revoke all on public.seek_items from anon, authenticated;
grant select, insert, update, delete on public.seek_items to service_role;

-- 2. Album, photo and version columns ----------------------------------------------------------
alter table public.library_projects
  add column if not exists seek_difficulty text
    check (seek_difficulty is null or seek_difficulty in ('easy', 'medium', 'challenging')),
  add column if not exists seek_title text
    check (seek_title is null or char_length(seek_title) <= 60),
  add column if not exists seek_locked_at timestamptz;

comment on column public.library_projects.seek_difficulty is
  'Seek & Find difficulty; null means the album is not a game book.';
comment on column public.library_projects.seek_locked_at is
  'When the first page was generated; the difficulty cannot change after this.';

alter table public.library_photos
  add column if not exists seek_item_ids uuid[] not null default '{}',
  add column if not exists seek_assigned_at timestamptz;

comment on column public.library_photos.seek_item_ids is
  'Seek & Find items assigned to this photo''s page, kept through remakes and edits.';
comment on column public.library_photos.seek_assigned_at is
  'When the page''s items were decided; set even when none were chosen (a challenging empty page), so a remake never re-rolls.';

alter table public.library_sheet_revisions
  add column if not exists seek_check jsonb;

comment on column public.library_sheet_revisions.seek_check is
  'Seek & Find vision check of this version: [{itemId, found, box:[x,y,w,h] (0..1), method}].';

-- 3. Answer keys -------------------------------------------------------------------------------
create table if not exists public.seek_answer_keys (
  id uuid primary key default gen_random_uuid(),
  token text not null unique check (char_length(token) >= 22),
  order_id uuid not null references public.book_orders (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  title text not null,
  snapshot jsonb not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.seek_answer_keys is
  'Seek & Find answer key of one placed order, frozen at placement; reached through the QR code.';

-- One key per order: the token printed in the QR code must never be replaced by a second row.
create unique index if not exists seek_answer_keys_order_idx on public.seek_answer_keys (order_id);

alter table public.seek_answer_keys enable row level security;
revoke all on public.seek_answer_keys from anon, authenticated;
grant select, insert, update, delete on public.seek_answer_keys to service_role;

-- 4. Cost attribution --------------------------------------------------------------------------
alter table public.vision_usage_events
  add column if not exists feature text,
  add column if not exists project_id uuid;

comment on column public.vision_usage_events.feature is
  'Optional feature tag (''seek'' for Seek & Find albums) for per-feature cost reports.';

create index if not exists vision_usage_events_feature_idx
  on public.vision_usage_events (feature, at desc)
  where feature is not null;
