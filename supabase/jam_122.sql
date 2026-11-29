-- Eternum Music 1.2.2: в «Слушать вместе» гости могут добавлять свои треки в очередь, ставить на паузу и пропускать.
-- Выполни один раз: Supabase -> SQL Editor -> New query -> вставь этот файл -> Run. Повторный запуск безопасен.
-- Как это работает: хост остаётся главным. Гость отправляет команду (jam_cmd), хост забирает её в течение секунды-двух,
-- выполняет и подтверждает (jam_ack). Состояние плеера по-прежнему пишет только хост.

alter table public.jams add column if not exists cmds jsonb not null default '[]'::jsonb;
alter table public.jams add column if not exists cmd_seq int not null default 0;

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

-- jam_get теперь отдаёт хосту ещё и команды гостей, а всем серверное время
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

grant execute on function public.jam_get(uuid) to authenticated;
grant execute on function public.jam_cmd(uuid, jsonb) to authenticated;
grant execute on function public.jam_ack(uuid, int) to authenticated;
