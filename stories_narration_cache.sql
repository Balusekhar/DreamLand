alter table public.stories
add column if not exists narration_cache jsonb not null default '{}'::jsonb;
