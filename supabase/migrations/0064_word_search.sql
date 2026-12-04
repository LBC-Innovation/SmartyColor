-- Word Search (spike): an album's pages can carry a word-search puzzle on a board the people in
-- the photo hold up. The image model draws the scene with a BLANK board; the server lays the
-- letters into it afterwards, so the puzzle is always exactly right.
--
--   * library_projects.word_search: the album's settings, null = off.
--       { wordTheme: text | null  (null = use the album's design theme),
--         grade: 0..8             (0 = kindergarten),
--         answerKey: boolean      (add answer-key pages at the back of the printed book) }
--   * library_projects.word_search_bank: the album's word bank, written by one small text-model
--     call per theme + grade and reused by every page (each page draws its own words from it).
--   * library_photos.word_search: the puzzle given to that photo's page. Kept on the photo, so
--     remakes, touch-ups and orientation changes keep the same puzzle.
--   * library_sheet_revisions.word_search: the puzzle printed on that version and where its board
--     is ({ puzzle, box: [x, y, w, h] as page fractions, method }). Answer keys read it.
--
-- Only the server (service role) writes these columns.

alter table public.library_projects
  add column if not exists word_search jsonb,
  add column if not exists word_search_bank jsonb;

comment on column public.library_projects.word_search is
  'Word Search settings {wordTheme, grade, answerKey}; null means the album has no word search.';
comment on column public.library_projects.word_search_bank is
  'Word Search word bank {key, words[]} for the current theme and grade, from one text-model call.';

alter table public.library_photos
  add column if not exists word_search jsonb;

comment on column public.library_photos.word_search is
  'The word-search puzzle assigned to this photo''s page, kept through remakes and edits.';

alter table public.library_sheet_revisions
  add column if not exists word_search jsonb;

comment on column public.library_sheet_revisions.word_search is
  'The word-search puzzle printed on this version and its board box {puzzle, box, method}.';
