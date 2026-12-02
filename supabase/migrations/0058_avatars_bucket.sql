-- Profile pictures. When someone signs in with Google or Facebook and has no avatar yet, the server
-- copies their provider photo here (Facebook's photo links expire, so we can't just store the link).
--
-- Public on purpose: profiles.avatar_url is used directly as an <img> src, and the photo is the
-- person's public profile picture anyway. Objects live at {user_id}/{random}.webp, so the path
-- can't be guessed from the user id alone. Only the server (service role) writes or deletes, so
-- there are no storage.objects policies for signed-in users.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 1048576, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = true,
      file_size_limit = 1048576,
      allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png'];
