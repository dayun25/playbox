-- Supabase / MemFire. Run as owner after 00. Requires the existing undercover service.
-- No UPDATE / DELETE of existing rooms or events during upgrade.
begin;
set local lock_timeout='5s';
do $$ begin
 if to_regprocedure('public.play_undercover(jsonb)') is null then raise exception '请先安装卧底服务'; end if;
end $$;
create table if not exists public.rooms(
 room_code text primary key, title text not null default '朋友聚会计分', initial_score numeric not null default 0,
 quick_steps jsonb not null default '[1,5,10]', players jsonb not null default '[]', host_client_id text not null default '',
 updated_at bigint not null default (extract(epoch from now())*1000)::bigint,
 created_at bigint not null default (extract(epoch from now())*1000)::bigint);
create table if not exists public.score_events(
 id text primary key, room_code text not null references public.rooms on delete cascade,
 payload jsonb not null, created_at bigint not null);
alter table public.rooms enable row level security;
alter table public.score_events enable row level security;
create index if not exists idx_score_events_room_time on public.score_events(room_code,created_at asc);
create schema if not exists playbox_private;
revoke all on schema playbox_private from public,anon,authenticated;
set local search_path=pg_catalog,playbox_private,pg_temp;

create table if not exists playbox_private.service_config(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default true, locked boolean not null default false,
 maintenance boolean not null default false, next_run timestamptz not null default now(),
 max_rooms int not null default 1000, creates int not null default 60,
 source_creates int not null default 5, source_joins int not null default 30,
 room_writes int not null default 120, max_players int not null default 12,
 max_events int not null default 10000, room_days int not null default 7 check(room_days>=7),
 source_header text, salt uuid not null default gen_random_uuid());
insert into service_config(singleton) values(true) on conflict do nothing;
update service_config set enabled=true;
create table if not exists playbox_private.rate_limits(
 bucket text primary key, tick timestamptz not null, used integer not null);
create index if not exists rate_expiry on playbox_private.rate_limits(tick);
create table if not exists playbox_private.service_stats(
 day date, service text, operation text, outcome text, calls bigint not null default 1,
 primary key(day,service,operation,outcome));
create table if not exists playbox_private.score_state(
 code text primary key references public.rooms on delete cascade,
 signal uuid unique not null default gen_random_uuid(), managed boolean not null default false,
 touched timestamptz not null default now(), version bigint not null default 1);
create index if not exists score_expiry on playbox_private.score_state(touched) where managed;
create table if not exists playbox_private.room_access(
 ticket uuid primary key default gen_random_uuid(), code text references public.rooms on delete cascade,
 access_id uuid not null unique default gen_random_uuid(), is_host boolean not null default false,
 player_id text, joined timestamptz not null default clock_timestamp());
create index if not exists room_access_code on playbox_private.room_access(code);
create unique index if not exists room_host on playbox_private.room_access(code) where is_host;
create table if not exists playbox_private.score_cursor(
 seq bigint generated always as identity primary key, code text not null,
 event_id text unique not null references public.score_events on delete cascade);
create index if not exists room_cursor on playbox_private.score_cursor(code,seq);
-- No room code, ticket, name or score is published.
create table if not exists public.playbox_signals(
 signal uuid primary key references playbox_private.score_state(signal) on delete cascade,
 version bigint not null);
alter table public.playbox_signals enable row level security;
revoke all on public.playbox_signals from public,anon,authenticated;
grant select on public.playbox_signals to anon,authenticated;
drop policy if exists playbox_signal_read on public.playbox_signals;
create policy playbox_signal_read on public.playbox_signals for select to anon, authenticated using(true);
do $$ begin
 if exists(select from pg_publication where pubname='supabase_realtime' and not puballtables)
    and not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='playbox_signals') then
    alter publication supabase_realtime add table public.playbox_signals;
 end if;
end $$;

-- Snapshot the prior grants once. Never store executable SQL supplied by a client.
create table if not exists playbox_private.previous_rights(
 tab text, who text, privilege text, primary key(tab,who,privilege));
create table if not exists playbox_private.baseline(
 singleton boolean primary key check(singleton), rooms bigint, events bigint,
 published text[], had_cleanup boolean, had_touch boolean);
do $$ begin
 if not exists(select from baseline) then
   insert into previous_rights select c.relname,coalesce(r.rolname,'PUBLIC'),x.privilege_type
   from pg_class c cross join lateral aclexplode(c.relacl) x left join pg_roles r on r.oid=x.grantee
   where c.oid in ('public.rooms'::regclass,'public.score_events'::regclass)
     and (x.grantee=0 or r.rolname in ('anon','authenticated'));
   insert into baseline select true,(select count(*) from public.rooms),(select count(*) from public.score_events),
     array(select tablename from pg_publication_tables where pubname='supabase_realtime'
       and schemaname='public' and tablename in ('rooms','score_events')),
     to_regprocedure('public.cleanup_expired_rooms(integer)') is not null,
     exists(select from pg_trigger where tgrelid='public.score_events'::regclass and tgname='trg_score_events_touch_room');
 end if;
 -- Keep the original routine and its ACL inaccessible to API roles. Old cron calls become no-ops.
 if (select had_cleanup from baseline) and to_regprocedure('playbox_private.cleanup_expired_rooms(integer)') is null then
    alter function public.cleanup_expired_rooms(integer) set schema playbox_private;
 end if;
 if to_regprocedure('playbox_private.play_undercover(jsonb)') is null then
    alter function public.play_undercover(jsonb) set schema playbox_private;
 end if;
end $$;
create or replace function public.cleanup_expired_rooms(ttl_days integer default 7)
returns integer language sql set search_path='' as 'select 0';
revoke execute on function public.cleanup_expired_rooms(integer) from public,anon,authenticated;

-- Backfill side tables only. Serialize event sequence allocation per room, even for old clients.
lock table public.rooms,public.score_events in share row exclusive mode;
insert into score_state(code,touched) select room_code,
  case when updated_at between 0 and 4102444800000 then to_timestamp(updated_at/1000.0) else now() end
  from public.rooms on conflict do nothing;
insert into public.playbox_signals select signal,version from score_state on conflict do nothing;
insert into score_cursor(code,event_id)
 select e.room_code,e.id from public.score_events e left join score_cursor c on c.event_id=e.id
 where c.event_id is null order by e.created_at,e.id;
create or replace function playbox_private.score_changed() returns trigger
language plpgsql security definer set search_path=pg_catalog,playbox_private,pg_temp as $$
declare s score_state;
begin
 insert into score_state(code) values(new.room_code)
 on conflict(code) do update set version=score_state.version+1,touched=clock_timestamp()
 returning * into s;
 insert into public.playbox_signals values(s.signal,s.version)
 on conflict(signal) do update set version=excluded.version;
 return new;
end $$;
drop trigger if exists score_changed on public.rooms;
create trigger score_changed after insert or update on public.rooms for each row execute function playbox_private.score_changed();

create or replace function playbox_private.score_inserted() returns trigger
language plpgsql security definer set search_path=pg_catalog,playbox_private,pg_temp as $$
begin
 update public.rooms set updated_at=(extract(epoch from clock_timestamp())*1000)::bigint where room_code=new.room_code;
 insert into score_cursor(code,event_id) values(new.room_code,new.id);
 return new;
end $$;
drop trigger if exists trg_score_events_touch_room on public.score_events;
drop trigger if exists score_inserted on public.score_events;
create trigger score_inserted after insert on public.score_events for each row execute function playbox_private.score_inserted();

-- Fixed windows. Misses return JSON errors, so rejected attempts commit their counters.
create or replace function playbox_private.allow_request(k text, cap int, cost int default 1)
returns boolean language plpgsql set search_path=pg_catalog,playbox_private,pg_temp as $$
begin
 if cost>cap then return false; end if;
 insert into rate_limits as l values(k,date_trunc('minute',clock_timestamp()),cost)
 on conflict(bucket) do update set tick=greatest(l.tick,excluded.tick),
 used=case when l.tick<excluded.tick then cost else l.used+cost end
 where l.tick<excluded.tick or l.used+cost<=cap;
 return found;
end $$;
create or replace function playbox_private.prune() returns void language plpgsql
set search_path=pg_catalog,playbox_private,pg_temp as $$
declare days int;
begin
 update service_config set next_run=now()+interval '1 hour'
 where enabled and locked and maintenance and next_run<=now() returning room_days into days;
 if not found then return; end if;
 -- Only rooms explicitly marked managed at creation after activation.
 delete from public.rooms r using (
   select x.room_code from public.rooms x join score_state s on s.code=x.room_code
   where s.managed and s.touched<now()-make_interval(days=>days)
   order by s.touched limit 50 for update of x,s skip locked
 ) old where r.room_code=old.room_code;
 delete from playbox_private.rooms where code in
   (select code from playbox_private.rooms where expires<=now() limit 50 for update skip locked);
 delete from rate_limits where bucket in (select bucket from rate_limits where tick<now()-interval '24 hours' limit 5000);
 delete from service_stats where day<current_date-29;
end $$;

-- Only accessible through the public wrappers. Seat tokens are generated on the server.
create or replace function playbox_private.score(req jsonb) returns jsonb
language plpgsql set search_path=pg_catalog,playbox_private,pg_temp as $$
declare
 op text:=req->>'action'; c text:=req->>'code'; m jsonb:=req->'meta';
 cfg service_config; a room_access; r public.rooms; s score_state;
 p jsonb; people jsonb; ev jsonb; batch jsonb:=req->'events';
 old_cursor bigint:=coalesce((req->>'after')::bigint,0); last_cursor bigint; data jsonb;
 t bigint:=(extract(epoch from clock_timestamp())*1000)::bigint;
begin
 select * into cfg from service_config;
 if c is null or c !~ '^[A-Z0-9]{4,12}$' then raise exception '房间码无效'; end if;
 if op='create' then
   if c !~ '^[A-Z0-9]{6}$' then raise exception '请使用六位房间码'; end if;
   if exists(select from public.rooms where room_code=c) then raise exception '房间码已占用'; end if;
   if (select count(*) from score_state where managed or touched>now()-interval '7 days')>=cfg.max_rooms
     then raise exception '有效房间已满'; end if;
   insert into public.rooms(room_code) values(c);
   update score_state set managed=cfg.maintenance and cfg.locked where code=c;
   insert into room_access(code,is_host) values(c,true) returning * into a;
 else
   if op='sync' then
     select * into r from public.rooms where room_code=c;
   else
     select * into r from public.rooms where room_code=c for update;
   end if;
   if not found then raise exception '房间不存在或已过期'; end if;
   select * into a from room_access where code=c and ticket=(req->>'ticket')::uuid;
   if not found then
     if op<>'join' then raise exception '请重新加入房间'; end if;
     if (select count(*) from room_access where code=c)>=64 then raise exception '房间设备数已满'; end if;
     insert into room_access(code) values(c) returning * into a;
   end if;
 end if;
 if op='leave' then
   if a.is_host then raise exception '请保留房主凭证'; end if;
   delete from room_access where ticket=a.ticket;
   return '{"left":true}';
 elsif op in ('create','meta','profile') then
   if op='profile' then
     -- Members may add themselves or change their own nickname/avatar, never another player's.
     p:=req->'player';
     if coalesce(p->>'id','') !~ '^[a-zA-Z0-9_-]{1,100}$' then raise exception '玩家编号无效'; end if;
     if a.player_id is null then
       if exists(select from jsonb_array_elements(r.players) j where j->>'id'=p->>'id') then
         raise exception '已有席位请由房主修改';
       end if;
       update room_access set player_id=p->>'id' where ticket=a.ticket returning * into a;
       people:=r.players||jsonb_build_array(p||'{"active":true}'::jsonb);
     else
       if a.player_id<>p->>'id' then raise exception '只能修改自己的席位'; end if;
       select jsonb_agg(case when j->>'id'=a.player_id then j||jsonb_build_object(
         'name',p->'name','avatarUrl',p->'avatarUrl') else j end order by i)
       into people from jsonb_array_elements(r.players) with ordinality x(j,i);
     end if;
   else
     if not a.is_host then raise exception '仅房主可管理房间'; end if;
     if jsonb_typeof(m->'title') is distinct from 'string' then raise exception '请输入房间名'; end if;
     people:=m->'players';
     if coalesce(length(m->>'title'),0) not between 1 and 100
        or jsonb_typeof(m->'initialScore') is distinct from 'number'
        or coalesce(jsonb_array_length(m->'quickSteps'),0) not between 1 and 4
        or exists(select from jsonb_array_elements(m->'quickSteps') j where jsonb_typeof(j)<>'number' or (j::text)::numeric<=0)
       then raise exception '房间设置无效'; end if;
     -- Preserve members who joined while the host was editing an older snapshot.
     if op='meta' then
       for p in select value from jsonb_array_elements(r.players) loop
         if not exists(select from jsonb_array_elements(people) j where j->>'id'=p->>'id') then
           people:=people||jsonb_build_array(p);
         elsif p ? 'avatarUrl' then
           select jsonb_agg(case when j->>'id'=p->>'id' and not j ? 'avatarUrl'
             then j||jsonb_build_object('avatarUrl',p->'avatarUrl') else j end order by i)
             into people from jsonb_array_elements(people) with ordinality x(j,i);
         end if;
       end loop;
     end if;
   end if;
   if coalesce(jsonb_array_length(people),0) not between 1 and 120 or octet_length(people::text)>400000 or
      (select count(*) from jsonb_array_elements(people) j where j->'active'='true') not between 1 and cfg.max_players or
      (select count(distinct j->>'id') from jsonb_array_elements(people) j)<>jsonb_array_length(people) or
      exists(select from jsonb_array_elements(people) j where
        coalesce(j->>'id','') !~ '^[a-zA-Z0-9_-]{1,100}$' or jsonb_typeof(j->'active') is distinct from 'boolean'
        or jsonb_typeof(j->'name') is distinct from 'string' or length(j->>'name') not between 1 and 32
        or jsonb_typeof(j->'color') not in ('string','null') or length(j->>'color')>64
        or jsonb_typeof(j->'avatarUrl') not in ('string','null') or length(j->>'avatarUrl')>32768
        or length(j->>'clientId')>128)
     then raise exception '玩家资料不合法或人数超限'; end if;
   update public.rooms set players=people,updated_at=t,
     initial_score=case when op='profile' then initial_score else (m->>'initialScore')::numeric end,
     title=case when op='profile' then title else m->>'title' end,
     quick_steps=case when op='profile' then quick_steps else m->'quickSteps' end,
     host_client_id=case when op='create' then coalesce(m->>'hostClientId','') else host_client_id end
     where room_code=c;
 elsif op='push' then
   if coalesce(jsonb_array_length(batch),0) not between 1 and 50 then raise exception '每批限 1～50 条流水'; end if;
   for ev in select value from jsonb_array_elements(batch) loop
     if exists(select from public.score_events where id=ev->>'id' and room_code=c and payload=ev) then continue; end if;
     if octet_length(ev::text)>4096 or coalesce(ev->>'id','') !~ '^[a-zA-Z0-9_-]{1,128}$'
        or coalesce(ev->>'createdAt','') !~ '^[0-9]{1,15}$' or jsonb_typeof(ev->'createdAt')<>'number'
        or coalesce(ev->>'type','') not in ('delta','batch','transfer','reset','undo')
        or (ev->>'type'='delta' and (jsonb_typeof(ev->'amount') is distinct from 'number' or
             not exists(select from jsonb_array_elements(r.players) j where j->>'id'=ev->>'playerId')))
        or (ev->>'type'='undo' and not exists(select from public.score_events where room_code=c and id=ev->>'targetEventId'))
        or (ev->>'type'='batch' and (jsonb_typeof(ev->'deltas') is distinct from 'object' or
             exists(select from jsonb_each(ev->'deltas') d where jsonb_typeof(d.value)<>'number'
               or not exists(select from jsonb_array_elements(r.players) j where j->>'id'=d.key))))
        or (ev->>'type'='transfer' and (jsonb_typeof(ev->'amountPerFrom') is distinct from 'number'
             or coalesce(jsonb_array_length(ev->'fromPlayerIds'),0) not between 1 and 12
             or not exists(select from jsonb_array_elements(r.players) j where j->>'id'=ev->>'toPlayerId')
             or exists(select from jsonb_array_elements_text(ev->'fromPlayerIds') f where f=ev->>'toPlayerId'
               or not exists(select from jsonb_array_elements(r.players) j where j->>'id'=f))))
       then raise exception '流水格式或大小不符合要求'; end if;
     insert into public.score_events(id,room_code,payload,created_at)
       values(ev->>'id',c,ev,(ev->>'createdAt')::bigint);
   end loop;
   if (select count(*) from score_cursor where code=c)>cfg.max_events then raise exception '房间流水已达上限'; end if;
   return '{"ok":true}';
 end if;
 -- Capture version before reading events. Later concurrent commits remain visible on the next pull.
 select * into s from score_state where code=c;
 select * into r from public.rooms where room_code=c;
 if op='sync' and req->>'version'=s.version::text then return '{"unchanged":true}'; end if;
 data:='[]'; last_cursor:=old_cursor;
 if op in ('sync','join') then
   select coalesce(jsonb_agg(b.payload order by b.seq),'[]'),coalesce(max(b.seq),old_cursor)
   into data,last_cursor from (select ix.seq,e.payload from score_cursor ix
    join public.score_events e on e.id=ix.event_id where ix.code=c and ix.seq>old_cursor order by ix.seq limit 100) b;
 end if;
 return jsonb_build_object('ticket',a.ticket,'accessId',a.access_id,'host',a.is_host,'memberId',a.player_id,'signal',s.signal,
    'version',s.version,'cursor',last_cursor,'more',jsonb_array_length(data)=100,'events',data,
    'meta',jsonb_build_object('roomCode',c,'players',r.players,'title',r.title,'quickSteps',r.quick_steps,
      'initialScore',r.initial_score,'hostClientId',r.host_client_id,'updatedAt',r.updated_at));
end $$;

-- Only the project owner can restore a missing host after checking the access ID out of band.
create or replace function playbox_private.restore_host(room text, seat uuid) returns void
language plpgsql security invoker set search_path=pg_catalog,playbox_private,pg_temp as $$
begin
 perform 1 from public.rooms where room_code=room for update;
 if exists(select from room_access where code=room and is_host) then raise exception '已有房主'; end if;
 update room_access set is_host=true where code=room and access_id=seat;
 if not found then raise exception '未找到对应席位'; end if;
 update score_state set version=version+1 where code=room;
end $$;
revoke all on function playbox_private.restore_host(text,uuid) from public,anon,authenticated;

create or replace function playbox_private.dispatch(svc text, req jsonb) returns jsonb
language plpgsql set search_path=pg_catalog,playbox_private,pg_temp as $$
declare
 op text; src text; cfg service_config; reply jsonb; result_type text:='ok'; allowed boolean:=true;
begin
 if jsonb_typeof(req) is distinct from 'object' or octet_length(req::text)>65536 then
    return '{"error":"请求无效或超过 64 KB"}'; end if;
 op:=req->>'action';
 if op is null or not (case when svc='score' then op in ('ping','create','join','sync','push','meta','profile','leave')
     else op in ('create','join','read','vote','reset','start','close','kick','leave') end)
 then return '{"error":"未知操作"}'; end if;
 select * into cfg from service_config;
 if not cfg.enabled then return '{"error":"服务维护中"}'; end if;
 if op='ping' then return '{"ok":true}'; end if;
 -- Never trust a forwarded address unless the operator has verified the proxy overwrites it.
 if cfg.source_header is not null then
   src:=nullif(current_setting('request.headers',true),'')::jsonb->>cfg.source_header;
 end if;
 src:=md5(cfg.salt::text||coalesce(nullif(src,''),nullif(req->>'device',''),req->>'ticket','legacy'));
 if op in ('create','join') then
   allowed:=allow_request('global:'||op,case when op='create' then cfg.creates else 600 end)
       and allow_request(src||op,case when op='create' then cfg.source_creates else cfg.source_joins end);
   if allowed and op='create' and cfg.maintenance and cfg.next_run<=now() then perform prune(); end if;
 elsif op in ('sync','read') then
   -- Bound the number of buckets even for invalid or randomly generated tickets.
   allowed:=allow_request('read:'||left(src,3),240);
 else
   allowed:=allow_request('write:'||left(src,3),180);
   if allowed and svc='score' and op in ('push','meta','profile') and
     exists(select from room_access where code=req->>'code' and ticket::text=req->>'ticket') then
     allowed:=allow_request('score:'|| (req->>'code'),cfg.room_writes,
       case when op='push' and jsonb_typeof(req->'events')='array' then greatest(1,jsonb_array_length(req->'events')) else 1 end);
   end if;
 end if;
 if not allowed then
   reply:='{"error":"操作频繁，请稍后重试","limited":true}'; result_type:='limited';
 else
   begin
     if svc='score' then reply:=score(req); else reply:=playbox_private.play_undercover(req-'device'); end if;
   exception
     when raise_exception then reply:=jsonb_build_object('error',sqlerrm); result_type:='rejected';
     when data_exception or integrity_constraint_violation then
       reply:='{"error":"请求格式异常或数据冲突"}'; result_type:='invalid';
     when others then
       reply:='{"error":"同步暂时失败，请重试"}'; result_type:='error';
       raise log 'playbox service=% operation=% sqlstate=%',svc,op,sqlstate;
   end;
 end if;
 insert into service_stats as st(day,service,operation,outcome) values(current_date,svc,op,result_type)
 on conflict(day,service,operation,outcome) do update set calls=st.calls+1;
 return reply;
end $$;

create or replace function public.score_service(req jsonb) returns jsonb
language sql security definer set search_path='' set lock_timeout='2s'
as $$ select playbox_private.dispatch('score',req) $$;
create or replace function public.play_undercover(req jsonb) returns jsonb
language sql security definer set search_path='' set lock_timeout='2s'
as $$ select playbox_private.dispatch('undercover',req) $$;
revoke all on function public.score_service(jsonb), public.play_undercover(jsonb) from public;
grant execute on function public.score_service(jsonb), public.play_undercover(jsonb) to anon,authenticated;
do $$ declare tab text; begin
 foreach tab in array array['service_config','score_state','score_cursor','room_access','rate_limits','service_stats','previous_rights','baseline'] loop
   execute format('alter table playbox_private.%I enable row level security',tab);
   execute format('revoke all on playbox_private.%I from public,anon,authenticated',tab);
 end loop;
end $$;
revoke all on function playbox_private.dispatch(text,jsonb), playbox_private.score(jsonb),
 playbox_private.score_changed(),playbox_private.score_inserted(),playbox_private.prune(),
 playbox_private.allow_request(text,int,int) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
