-- Eternum Music 1.4.1: DJ-миксы.
-- Выполни один раз: Supabase -> SQL Editor -> New query -> вставь этот файл -> Run. Повторный запуск безопасен.
-- Без него пульт играет и записывает, но миксы остаются только на компьютере автора.
create table if not exists public.mixes (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  is_public boolean not null default false,
  duration_ms int not null check (duration_ms between 0 and 1300000),
  score int not null default 0,
  covers jsonb not null default '[]'::jsonb,
  recipe jsonb not null check (jsonb_typeof(recipe) = 'object' and octet_length(recipe::text) < 3000000),
  created_at timestamptz default now()
);
create index if not exists mixes_owner on public.mixes (owner);
create index if not exists mixes_public on public.mixes (created_at desc) where is_public;
alter table public.mixes enable row level security;
drop policy if exists "mx read" on public.mixes;
drop policy if exists "mx write" on public.mixes;
create policy "mx read" on public.mixes for select to authenticated using (is_public or owner = auth.uid());
create policy "mx write" on public.mixes for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
