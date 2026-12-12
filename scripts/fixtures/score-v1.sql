-- ============================================================
-- 聚玩工具箱 · 全能计分板 — MemFire Cloud 一键建表脚本
-- 使用方法：打开 MemFire Cloud 控制台 -> SQL 编辑器 -> 粘贴执行即可
-- ============================================================

-- 1. 房间元信息表
create table if not exists public.rooms (
  room_code text primary key,
  title text not null default '朋友聚会计分',
  initial_score numeric not null default 0,
  quick_steps jsonb not null default '[1, 5, 10]'::jsonb,
  players jsonb not null default '[]'::jsonb,
  host_client_id text not null default '',
  updated_at bigint not null default (extract(epoch from now()) * 1000)::bigint,
  created_at timestamptz not null default now()
);

-- 2. 不可变记分流水表（支持并发多端合并、精准撤销与实时推送）
create table if not exists public.score_events (
  id text primary key,
  room_code text not null references public.rooms(room_code) on delete cascade,
  payload jsonb not null,
  created_at bigint not null
);

create index if not exists idx_score_events_room_time
  on public.score_events (room_code, created_at asc);

-- 3. 开启行级安全策略（RLS）：允许匿名端按房间号创建/加入/追加流水，禁止随意删除房间
alter table public.rooms enable row level security;
alter table public.score_events enable row level security;

drop policy if exists "rooms_select_all" on public.rooms;
create policy "rooms_select_all"
  on public.rooms for select
  to anon, authenticated
  using (true);

drop policy if exists "rooms_insert_all" on public.rooms;
create policy "rooms_insert_all"
  on public.rooms for insert
  to anon, authenticated
  with check (char_length(room_code) between 4 and 12);

drop policy if exists "rooms_update_all" on public.rooms;
create policy "rooms_update_all"
  on public.rooms for update
  to anon, authenticated
  using (true)
  with check (char_length(room_code) between 4 and 12);

drop policy if exists "score_events_select_all" on public.score_events;
create policy "score_events_select_all"
  on public.score_events for select
  to anon, authenticated
  using (true);

drop policy if exists "score_events_insert_all" on public.score_events;
create policy "score_events_insert_all"
  on public.score_events for insert
  to anon, authenticated
  with check (char_length(room_code) between 4 and 12);

-- 4. 开启 Realtime 实时订阅推送（一人记分，全桌秒刷新）
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'rooms'
  ) then
    alter publication supabase_realtime add table public.rooms;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'score_events'
  ) then
    alter publication supabase_realtime add table public.score_events;
  end if;
end $$;

-- 5. 自动过期清理（默认 7 天无任何记分活动的房间自动级联删除）
create index if not exists idx_rooms_updated_at
  on public.rooms (updated_at asc);

-- 每次新增记分流水时自动刷新对应房间的 updated_at，防止活跃老房间被误删
create or replace function public.touch_room_updated_at()
returns trigger
language plpgsql
security definer
as $$
begin
  update public.rooms
  set updated_at = greatest(updated_at, new.created_at)
  where room_code = new.room_code;
  return new;
end;
$$;

drop trigger if exists trg_score_events_touch_room on public.score_events;
create trigger trg_score_events_touch_room
  after insert on public.score_events
  for each row
  execute function public.touch_room_updated_at();

-- 清理过期房间（最小允许 ttl_days >= 1，防止误删当天活跃房间；rooms 删除会自动级联删除 score_events）
create or replace function public.cleanup_expired_rooms(ttl_days integer default 7)
returns integer
language plpgsql
security definer
as $$
declare
  safe_days integer := greatest(1, coalesce(ttl_days, 7));
  cutoff_ms bigint := (extract(epoch from now()) * 1000)::bigint - safe_days::bigint * 86400000;
  deleted_count integer := 0;
begin
  delete from public.rooms
  where updated_at < cutoff_ms;
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

grant execute on function public.cleanup_expired_rooms(integer) to anon, authenticated;

-- 若实例已启用 pg_cron 扩展，自动注册每日凌晨 04:00 定时清理任务
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'playbox_cleanup_expired_rooms') then
      perform cron.schedule(
        'playbox_cleanup_expired_rooms',
        '0 4 * * *',
        'select public.cleanup_expired_rooms(7);'
      );
    end if;
  end if;
exception
  when others then
    -- 免费版未开启 pg_cron 时忽略，前端开新房时会按 6 小时节流自动调用 cleanup_expired_rooms RPC 兜底
    null;
end $$;
