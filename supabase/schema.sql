-- Eternum Music 1.0.0: облачная схема.
-- Supabase -> SQL Editor -> New query -> вставь ВСЁ -> Run. Можно запускать повторно.

create extension if not exists pgcrypto;

-- ============ Профили ============
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nick text not null check (char_length(nick) between 2 and 24),
  bio text not null default '' check (char_length(bio) <= 300),
  avatar text,
  banner text,
  last_track jsonb,
  last_seen timestamptz default now(),
  created_at timestamptz default now()
);
create unique index if not exists profiles_nick_lower on public.profiles (lower(nick));

create or replace function public.free_nick(base text, self uuid default null)
returns text language plpgsql as $$
declare n text := left(coalesce(nullif(trim(base), ''), 'user'), 20); cand text; c int := 0;
begin
  if char_length(n) < 2 then n := n || 'user'; end if;
  cand := n;
  while exists (select 1 from public.profiles where lower(nick) = lower(cand) and id is distinct from self) loop
    c := c + 1; cand := n || floor(random() * 9000 + 1000)::int; exit when c > 30;
  end loop;
  return cand;
end $$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, nick)
  values (new.id, public.free_nick(coalesce(new.raw_user_meta_data->>'nick', split_part(new.email, '@', 1))))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- профили для уже существующих аккаунтов
do $$
declare u record;
begin
  for u in select id, email, raw_user_meta_data from auth.users x where not exists (select 1 from public.profiles p where p.id = x.id) loop
    insert into public.profiles (id, nick)
    values (u.id, public.free_nick(coalesce(u.raw_user_meta_data->>'nick', split_part(u.email, '@', 1))));
  end loop;
end $$;

alter table public.profiles enable row level security;
drop policy if exists "profiles read" on public.profiles;
drop policy if exists "profiles insert" on public.profiles;
drop policy if exists "profiles update" on public.profiles;
create policy "profiles read" on public.profiles for select to authenticated using (true);
create policy "profiles insert" on public.profiles for insert to authenticated with check (auth.uid() = id);
create policy "profiles update" on public.profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

-- ============ Друзья ============
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester uuid not null references public.profiles(id) on delete cascade,
  addressee uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz default now(),
  check (requester <> addressee)
);
create unique index if not exists friendships_pair on public.friendships (least(requester, addressee), greatest(requester, addressee));

create or replace function public.are_friends(a uuid, b uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.friendships
    where status = 'accepted' and ((requester = a and addressee = b) or (requester = b and addressee = a)))
$$;

alter table public.friendships enable row level security;
drop policy if exists "fr read" on public.friendships;
drop policy if exists "fr insert" on public.friendships;
drop policy if exists "fr update" on public.friendships;
drop policy if exists "fr delete" on public.friendships;
create policy "fr read" on public.friendships for select to authenticated
  using (status = 'accepted' or auth.uid() in (requester, addressee));
create policy "fr insert" on public.friendships for insert to authenticated
  with check (requester = auth.uid() and status = 'pending');
create policy "fr update" on public.friendships for update to authenticated
  using (addressee = auth.uid()) with check (addressee = auth.uid() and status = 'accepted');
create policy "fr delete" on public.friendships for delete to authenticated
  using (auth.uid() in (requester, addressee));

-- ============ Подписки на артистов ============
create table if not exists public.follows (
  user_id uuid not null references public.profiles(id) on delete cascade,
  artist_key text not null,
  artist jsonb not null,
  created_at timestamptz default now(),
  primary key (user_id, artist_key)
);
alter table public.follows enable row level security;
drop policy if exists "follows read" on public.follows;
drop policy if exists "follows write" on public.follows;
create policy "follows read" on public.follows for select to authenticated using (true);
create policy "follows write" on public.follows for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ============ Любимые треки ============
create table if not exists public.likes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  track_key text not null,
  track jsonb not null,
  created_at timestamptz default now(),
  primary key (user_id, track_key)
);
alter table public.likes enable row level security;
drop policy if exists "likes read" on public.likes;
drop policy if exists "likes write" on public.likes;
create policy "likes read" on public.likes for select to authenticated using (true);
create policy "likes write" on public.likes for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ============ История прослушивания (личная, для миксов дня) ============
create table if not exists public.history (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  track jsonb not null,
  played_at timestamptz not null default now()
);
create index if not exists history_user_time on public.history (user_id, played_at desc);
alter table public.history enable row level security;
drop policy if exists "history own" on public.history;
create policy "history own" on public.history for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ============ Плейлисты ============
create table if not exists public.playlists (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  cover text,
  is_public boolean not null default false,
  tracks jsonb not null default '[]'::jsonb,
  track_count int generated always as (jsonb_array_length(tracks)) stored,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists playlists_owner on public.playlists (owner);
alter table public.playlists enable row level security;
drop policy if exists "pl read" on public.playlists;
drop policy if exists "pl write" on public.playlists;
create policy "pl read" on public.playlists for select to authenticated using (is_public or owner = auth.uid());
create policy "pl write" on public.playlists for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());

-- ============ Совместное прослушивание (до 4 человек, хост + 3 гостя) ============
create table if not exists public.jams (
  id uuid primary key default gen_random_uuid(),
  host uuid not null references public.profiles(id) on delete cascade,
  queue jsonb not null default '[]'::jsonb,
  idx int not null default 0,
  playing boolean not null default false,
  pos_ms int not null default 0,
  state_at timestamptz not null default now(),
  rev int not null default 0,
  cmds jsonb not null default '[]'::jsonb,
  cmd_seq int not null default 0,
  created_at timestamptz default now()
);
create table if not exists public.jam_members (
  jam_id uuid not null references public.jams(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'invited' check (status in ('invited', 'joined')),
  invited_at timestamptz default now(),
  primary key (jam_id, user_id)
);

create or replace function public.is_jam_host(j uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.jams where id = j and host = auth.uid())
$$;
create or replace function public.is_jam_member(j uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.jams where id = j and host = auth.uid())
      or exists (select 1 from public.jam_members where jam_id = j and user_id = auth.uid())
$$;

create or replace function public.jam_limit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.jam_members where jam_id = new.jam_id) >= 3 then
    raise exception 'Максимум 4 человека в сессии';
  end if;
  return new;
end $$;
drop trigger if exists jam_members_limit on public.jam_members;
create trigger jam_members_limit before insert on public.jam_members for each row execute function public.jam_limit();

alter table public.jams enable row level security;
alter table public.jam_members enable row level security;
drop policy if exists "jam read" on public.jams;
drop policy if exists "jam insert" on public.jams;
drop policy if exists "jam delete" on public.jams;
create policy "jam read" on public.jams for select to authenticated using (public.is_jam_member(id));
create policy "jam insert" on public.jams for insert to authenticated with check (host = auth.uid());
create policy "jam delete" on public.jams for delete to authenticated using (host = auth.uid());

drop policy if exists "jm read" on public.jam_members;
drop policy if exists "jm insert" on public.jam_members;
drop policy if exists "jm update" on public.jam_members;
drop policy if exists "jm delete" on public.jam_members;
create policy "jm read" on public.jam_members for select to authenticated using (public.is_jam_member(jam_id));
create policy "jm insert" on public.jam_members for insert to authenticated
  with check (public.is_jam_host(jam_id) and status = 'invited' and public.are_friends(auth.uid(), user_id));
create policy "jm update" on public.jam_members for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and status = 'joined');
create policy "jm delete" on public.jam_members for delete to authenticated
  using (user_id = auth.uid() or public.is_jam_host(jam_id));

-- Состояние сессии. Время считается на сервере, поэтому часы на компьютерах не важны.
create or replace function public.jam_get(p_jam uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.jams;
begin
  if not public.is_jam_member(p_jam) then return null; end if;
  select * into r from public.jams where id = p_jam;
  if not found then return null; end if;
  return jsonb_build_object(
    'id', r.id, 'host', r.host, 'queue', r.queue, 'idx', r.idx, 'playing', r.playing,
    'pos_ms', r.pos_ms, 'rev', r.rev,
    'age_ms', (extract(epoch from (now() - r.state_at)) * 1000)::int,
    'now_ms', (extract(epoch from now()) * 1000)::bigint,
    'cmd_seq', r.cmd_seq,
    'cmds', case when r.host = auth.uid() then r.cmds else '[]'::jsonb end,
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.user_id, 'status', m.status)), '[]'::jsonb)
                from public.jam_members m where m.jam_id = p_jam));
end $$;


create or replace function public.jam_set(p_jam uuid, p_queue jsonb, p_idx int, p_playing boolean, p_pos int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_jam_host(p_jam) then raise exception 'Только хост управляет сессией'; end if;
  update public.jams set
    queue = coalesce(p_queue, queue), idx = p_idx, playing = p_playing, pos_ms = greatest(p_pos, 0),
    state_at = now(), rev = rev + 1
  where id = p_jam;
end $$;

grant execute on function public.jam_get(uuid) to authenticated;
grant execute on function public.jam_set(uuid, jsonb, int, boolean, int) to authenticated;
-- Участник, который уже вошёл в сессию (приглашённый, но не принявший, команды слать не может)
create or replace function public.is_jam_joined(j uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.jams where id = j and host = auth.uid())
      or exists (select 1 from public.jam_members where jam_id = j and user_id = auth.uid() and status = 'joined')
$$;

-- Команда от гостя хосту: {c: 'add' | 'pp' | 'next' | 'prev', ...}. Храним последние 30.
create or replace function public.jam_cmd(p_jam uuid, p_cmd jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_jam_joined(p_jam) then raise exception 'Ты не участник сессии'; end if;
  if jsonb_typeof(p_cmd) <> 'object' or length(p_cmd::text) > 30000 then raise exception 'Некорректная команда'; end if;
  if coalesce(p_cmd->>'c', '') not in ('add', 'pp', 'next', 'prev') then raise exception 'Неизвестная команда'; end if;
  update public.jams set
    cmd_seq = cmd_seq + 1,
    cmds = (select coalesce(jsonb_agg(e.value order by (e.value->>'n')::int), '[]'::jsonb)
            from (select value from jsonb_array_elements(
                    cmds || jsonb_build_array(p_cmd || jsonb_build_object('n', cmd_seq + 1, 'by', auth.uid(), 'at', (extract(epoch from now()) * 1000)::bigint)))
                  order by (value->>'n')::int desc limit 30) e)
  where id = p_jam;
end $$;

-- Хост подтверждает, что выполнил команды до номера p_upto включительно
create or replace function public.jam_ack(p_jam uuid, p_upto int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_jam_host(p_jam) then raise exception 'Только хост'; end if;
  update public.jams set
    cmds = (select coalesce(jsonb_agg(e.value), '[]'::jsonb) from jsonb_array_elements(cmds) e where (e.value->>'n')::int > p_upto)
  where id = p_jam;
end $$;


grant execute on function public.jam_cmd(uuid, jsonb) to authenticated;
grant execute on function public.jam_ack(uuid, int) to authenticated;

-- ============ Часы прослушивания (1.2.3) ============
alter table public.profiles add column if not exists listen_ms bigint not null default 0;
create or replace function public.add_listen(ms bigint) returns void
language sql security definer set search_path = public as $$
  update public.profiles set listen_ms = listen_ms + least(greatest(ms, 0), 43200000) where id = auth.uid();
$$;
grant execute on function public.add_listen(bigint) to authenticated;

-- ============ DJ-миксы (1.4.1) ============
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
