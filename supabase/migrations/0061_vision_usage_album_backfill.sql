-- A book's AI cost, for the admin customer drawer's Orders tab.
--
-- Until now only Seek & Find calls carried the album (project_id), so an ordinary book showed $0 of
-- AI. The app now tags coloring pages, touch-ups and portraits with their album. This backfills
-- older calls: each one is matched to the page version it produced, which the same account saves a
-- few seconds after the call (median about 3 s; up to a minute is allowed for slow touch-ups).
-- Calls whose page was later deleted can't be traced and stay untagged; they still count in the
-- account's lifetime AI cost.

update public.vision_usage_events e
   set project_id = m.project_id
  from (
    select ev.id,
           (select p.project_id
              from public.library_sheet_revisions r
              join public.library_photos p on p.id = r.photo_id
             where r.user_id = ev.user_id
               and r.created_at >= ev.at - interval '5 seconds'
               and r.created_at <  ev.at + interval '60 seconds'
             order by r.created_at
             limit 1) as project_id
      from public.vision_usage_events ev
     where ev.project_id is null
       and ev.user_id is not null
       and ev.operation in ('photoToColoring', 'correctPhotoColoring', 'photoToPortrait')
  ) m
 where e.id = m.id
   and m.project_id is not null;

-- The Orders tab reads one album's AI calls at a time.
create index if not exists vision_usage_events_project_idx
  on public.vision_usage_events (project_id)
  where project_id is not null;
