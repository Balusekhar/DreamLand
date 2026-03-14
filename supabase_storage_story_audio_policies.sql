-- Run this in Supabase SQL Editor to fix "new row violates row-level security policy"
-- when uploading narration to the story-audio bucket.
--
-- These policies allow:
-- - Authenticated and anon users to INSERT (upload) and UPDATE (upsert) objects in story-audio
-- - Anyone to SELECT (read) so public narration URLs work

create policy "story_audio_insert"
on storage.objects
for insert
to public
with check (bucket_id = 'story-audio');

create policy "story_audio_update"
on storage.objects
for update
to public
using (bucket_id = 'story-audio');

create policy "story_audio_select"
on storage.objects
for select
to public
using (bucket_id = 'story-audio');
