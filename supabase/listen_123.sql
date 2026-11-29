-- Eternum Music 1.2.3: часы прослушивания в профиле.
-- Выполни один раз: Supabase -> SQL Editor -> New query -> вставь этот файл -> Run. Повторный запуск безопасен.
-- Без него приложение всё равно считает время локально, но другие пользователи его не увидят.
alter table public.profiles add column if not exists listen_ms bigint not null default 0;

create or replace function public.add_listen(ms bigint) returns void
language sql security definer set search_path = public as $$
  update public.profiles set listen_ms = listen_ms + least(greatest(ms, 0), 43200000) where id = auth.uid();
$$;
grant execute on function public.add_listen(bigint) to authenticated;
