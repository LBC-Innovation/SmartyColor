-- Signed-in users could write some tables straight through the Supabase REST API with their own
-- token, skipping the app's API. The worst case: resetting library_photos.edit_count to 0 for
-- unlimited free Creative Touch-Ups. The app never writes these tables as the user (every read
-- and write goes through the server's service-role client), so take the write grants away.
-- Row-level security and the owner-only SELECT policies stay as they are.

revoke insert, update, delete, truncate on table
  public.library_projects,
  public.library_photos,
  public.library_sheet_revisions,
  public.book_order_carts,
  public.coloring_sessions,
  public.generated_sheets
from anon, authenticated;

-- TRUNCATE ignores row-level security. PostgREST can't send it, but no API role needs it.
revoke truncate on all tables in schema public from anon, authenticated;

-- Trigger functions, not meant to be called through /rest/v1/rpc.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.release_purchase_code_on_cancel() from public, anon, authenticated;

-- Pin search_path on the functions the security advisor flagged.
do $$
declare
  fn regprocedure;
begin
  for fn in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('admin_unverify_user', 'has_permission', 'library_file_kind', 'set_updated_at')
  loop
    execute format('alter function %s set search_path = public, pg_temp', fn);
  end loop;
end $$;
