-- Supabase / MemFire. Run as owner after 00. Preserves existing undercover seats.
-- No UPDATE / DELETE of existing rooms or events during upgrade.
begin;
set local lock_timeout='5s';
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
create table if not exists playbox_private.rooms (
  code text primary key,
  expires timestamptz default now() + interval '6 hours',
  phase text default 'waiting',
  turn int default 0,
  spy uuid,
  common_word text,
  odd_word text,
  notice text default '',
  winner text
);
create table if not exists playbox_private.seats (
  room text references playbox_private.rooms on delete cascade,
  id uuid primary key default gen_random_uuid(),
  ticket uuid default gen_random_uuid(),
  name text not null,
  joined timestamptz default clock_timestamp(),
  host boolean default false,
  alive boolean default true,
  vote uuid,
  unique(room,name)
);
alter table playbox_private.rooms enable row level security;
alter table playbox_private.seats enable row level security;
revoke all on playbox_private.rooms,playbox_private.seats from public,anon,authenticated;
create index if not exists playbox_seat_ticket on playbox_private.seats(room,ticket);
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


-- Undercover profile extension
-- Lock before allocating cursors. One version bump per room per statement,
-- including when a client retries a partially accepted group of events.
create or replace function playbox_private.score_inserted() returns trigger
language plpgsql security definer set search_path=pg_catalog,playbox_private,pg_temp as $$
declare target text;
begin
 for target in select distinct room_code from inserted_events order by room_code loop
   update public.rooms set updated_at=(extract(epoch from clock_timestamp())*1000)::bigint
    where room_code=target;
   insert into playbox_private.score_cursor(code,event_id)
     select room_code,id from inserted_events where room_code=target order by created_at,id;
 end loop;
 return null;
end $$;
revoke all on function playbox_private.score_inserted() from public,anon,authenticated;
drop trigger if exists trg_score_events_touch_room on public.score_events;
drop trigger if exists score_inserted on public.score_events;
create trigger score_inserted after insert on public.score_events referencing new table as inserted_events
 for each statement execute function playbox_private.score_inserted();

alter table playbox_private.score_state add column if not exists archived boolean not null default false;
alter table playbox_private.rooms add column if not exists game_mode text not null default 'classic'
  check (game_mode in ('classic','informed','blank'));
alter table playbox_private.seats add column if not exists avatar text not null default '';
alter table playbox_private.seats add column if not exists last_seen timestamptz not null default now();
alter table playbox_private.rooms
  add column if not exists sync_revision bigint not null default 1,
  add column if not exists roster_revision bigint not null default 1,
  add column if not exists sync_signal uuid not null default gen_random_uuid(),
  add column if not exists extra_spies uuid[] not null default '{}',
  add column if not exists reveal_votes boolean not null default false,
  add column if not exists vote_history jsonb not null default '[]'::jsonb;

create or replace function playbox_private.bump_party_revision() returns trigger
language plpgsql set search_path='' as $$
begin
 new.sync_revision:=old.sync_revision+1;
 return new;
end $$;
revoke all on function playbox_private.bump_party_revision() from public,anon,authenticated;
drop trigger if exists party_revision on playbox_private.rooms;
create trigger party_revision before update on playbox_private.rooms
 for each row execute function playbox_private.bump_party_revision();

-- Broadcast only an invalidation after a committed change. The channel has no
-- room code, credentials, votes or role data. Tickets are still required to read.
create or replace function playbox_private.party_changed() returns trigger
language plpgsql security definer set search_path='' as $$
declare sig uuid;
begin
 if tg_table_name='rooms' then
   sig:=old.sync_signal;
 else
   -- Clearing votes on deal/reset/round completion has its own room update.
   if tg_op='UPDATE' and new.vote is null and new.name=old.name and new.avatar=old.avatar then
     return null;
   end if;
   -- Room update and notification commit together. Votes keep the avatar cache.
   update playbox_private.rooms set roster_revision=roster_revision+
     case when tg_op='UPDATE' and new.name=old.name and new.avatar=old.avatar then 0 else 1 end
     where code=case when tg_op='DELETE' then old.room else new.room end;
   return null;
 end if;
 if sig is not null and to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
   begin
     perform realtime.send('{}'::jsonb,'changed','party_'||sig::text,false);
   exception when others then
     raise warning 'Playbox realtime notification unavailable: %',sqlstate;
   end;
 end if;
 return null;
end $$;
revoke all on function playbox_private.party_changed() from public,anon,authenticated;
drop trigger if exists party_seat_changed on playbox_private.seats;
create trigger party_seat_changed after insert or update of name,avatar,vote,alive,host or delete on playbox_private.seats
 for each row execute function playbox_private.party_changed();
drop trigger if exists party_round_changed on playbox_private.rooms;
create trigger party_round_changed after update or delete on playbox_private.rooms
 for each row execute function playbox_private.party_changed();

-- Projection only. No dealing, scoring, membership changes or voting via the Data API.
create or replace function playbox_private.snapshot(req jsonb) returns jsonb
language plpgsql stable set search_path=pg_catalog,playbox_private,pg_temp as $$
declare
 c text:=req->>'code'; token uuid:=(req->>'ticket')::uuid; result jsonb;
 roster_tag text; snapshot_tag text;
 presence jsonb; room_phase text; room_turn int; revision bigint; history_len int;
 history_base int:=0;
 a room_access; r public.rooms; s score_state; data jsonb; last_cursor bigint;
 old_cursor bigint:=coalesce((req->>'after')::bigint,0);
begin
 if token is null then return '{"error":"缺少房间凭证"}'; end if;
 if req->>'action'='read' then
  -- STABLE gives the version probe and subsequent read the same MVCC snapshot.
  -- Always validate membership before honoring a cache tag.
  select g.phase,g.turn,g.sync_revision,md5(g.sync_signal::text||':'||g.roster_revision::text),
    g.sync_signal::text||':'||caller.id::text
  into room_phase,room_turn,revision,roster_tag,snapshot_tag
  from playbox_private.rooms g join playbox_private.seats caller on caller.room=g.code
    and caller.ticket=token where g.code=c and g.expires>now();
  if not found then
    if not exists(select from playbox_private.rooms where code=c and expires>now()) then
      return '{"error":"房间不存在或已过期"}';
    end if;
    return '{"error":"座位已失效"}';
  end if;
  select coalesce(jsonb_object_agg(id::text,case when last_seen < now()-interval '90 seconds'
    then 'offline' else 'away' end),'{}'::jsonb) into presence
    from playbox_private.seats where room=c and alive and last_seen < now()-interval '45 seconds';
  snapshot_tag:=md5('v11:'||snapshot_tag||':'||revision::text||':'||presence::text);
  if req->>'etag'=snapshot_tag then return '{"unchanged":true}'; end if;
  if req->>'rosterTag'=roster_tag and room_phase='playing' and req->>'baseTurn'=room_turn::text then
    return jsonb_build_object('etag',snapshot_tag,'turn',room_turn,'rosterTag',roster_tag,
      'revision',revision,'presence',presence,'votedIds',coalesce(
      (select jsonb_agg(id order by joined,id) from playbox_private.seats where room=c and vote is not null),'[]'::jsonb));
  end if;
  -- Only extend a contiguous history from this deal. Reset/start advance turn without a ballot.
  -- Return the whole history on finish so previously hidden roles are revealed.
  if room_phase='playing' and req->>'historyLength' ~ '^[0-9]{1,6}$' and req->>'baseTurn' ~ '^[0-9]{1,8}$' then
    select jsonb_array_length(vote_history) into history_len from playbox_private.rooms where code=c;
    if (req->>'baseTurn')::int-(req->>'historyLength')::int=room_turn-history_len
       and (req->>'historyLength')::int<=history_len and req->>'rosterTag'=roster_tag then
      history_base:=(req->>'historyLength')::int;
    end if;
  end if;
  select jsonb_build_object(
    'revision',revision,'presence',presence,'historyBase',history_base,
    'code',c,'phase',g.phase,'turn',g.turn,'notice',g.notice,'winner',g.winner,
    'signal',case when to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then g.sync_signal end,
    'me',caller.id,'ticket',caller.ticket,'mode',g.game_mode,
    'revealVotes',g.reveal_votes,'voteHistory',case
      when history_base=0 and (g.reveal_votes or g.phase='finished') then g.vote_history
      else coalesce((select jsonb_agg(case when g.reveal_votes then g.vote_history->i
        else (g.vote_history->i)-'victimRole'-'ballots' end order by i)
        from generate_series(history_base,jsonb_array_length(g.vote_history)-1) i),'[]'::jsonb) end,
    'spyCount',1+cardinality(g.extra_spies),
    'myRole',case when g.phase='playing' and g.game_mode='informed' then
      case when caller.id=g.spy or caller.id=any(g.extra_spies) then 'spy' else 'civilian' end end,
    'word',case when caller.id=g.spy or caller.id=any(g.extra_spies) then g.odd_word else g.common_word end,
    'players',(
      select jsonb_agg(jsonb_build_object(
        'id',p.id,'name',p.name,'avatar',case when req->>'rosterTag'=roster_tag then null else p.avatar end,
        'host',p.host,'alive',p.alive,'voted',p.vote is not null,
        'word',case when g.phase='finished' then
          case when p.id=g.spy or p.id=any(g.extra_spies) then g.odd_word else g.common_word end end,
        'spy',case when g.phase='finished' then p.id=g.spy or p.id=any(g.extra_spies) end,
        'eliminatedRole',case when not p.alive and (g.phase='finished' or (g.phase='playing' and g.reveal_votes)) then
          case when p.id=g.spy or p.id=any(g.extra_spies) then '卧底' else '平民' end end
      ) order by p.joined,p.id)
      from playbox_private.seats p where p.room=g.code
    )
  ) into result
  from playbox_private.rooms g
  join playbox_private.seats caller on caller.room=g.code and caller.ticket=token
  where g.code=c and g.expires>now();

   if result is not null then
     if req->>'rosterTag'=roster_tag then
       result:=jsonb_set(result,'{players}',(select jsonb_agg(p-'avatar' order by i)
         from jsonb_array_elements(result->'players') with ordinality as seats(p,i)));
       result:=result||'{"cachedAvatars":true}'::jsonb;
     end if;
     return result||jsonb_build_object('etag',snapshot_tag,'rosterTag',roster_tag);
   end if;
   if not exists(select from playbox_private.rooms where code=c and expires>now()) then
     return '{"error":"房间不存在或已过期"}';
   end if;
   return '{"error":"座位已失效"}';
 end if;
 if req->>'action' is distinct from 'sync' then return '{"error":"只支持查询"}'; end if;
 select * into a from room_access where code=c and ticket=token;
 if not found then return '{"error":"请重新加入房间"}'; end if;
 select * into s from score_state where code=c;
 -- A version can arrive before the final page. A lagging cursor must still catch up.
 if req->>'version'=s.version::text and
    (not (req?'after') or not exists(select from score_cursor where code=c and seq>old_cursor))
 then return '{"unchanged":true}'; end if;
 select * into r from public.rooms where room_code=c;
 data:='[]'; last_cursor:=old_cursor;
 if not (req?'skipEvents') then
   select coalesce(jsonb_agg(b.payload order by b.seq),'[]'),coalesce(max(b.seq),old_cursor)
   into data,last_cursor from (select ix.seq,e.payload from score_cursor ix
    join public.score_events e on e.id=ix.event_id where ix.code=c and ix.seq>old_cursor order by ix.seq limit 100) b;
 end if;
 roster_tag:=md5(r.players::text);
 return jsonb_build_object('ticket',a.ticket,'accessId',a.access_id,'host',a.is_host,'memberId',a.player_id,'signal',s.signal,
    'playersTag',roster_tag,'archived',s.archived,
    'version',s.version,'cursor',last_cursor,'more',jsonb_array_length(data)=100,'events',data,
    'meta',jsonb_build_object('roomCode',c,'players',case when req->>'playersTag'=roster_tag then null else r.players end,'title',r.title,'quickSteps',r.quick_steps,
      'initialScore',r.initial_score,'hostClientId',r.host_client_id,'updatedAt',r.updated_at));
end $$;


-- Coarse heartbeat writes do not update game revisions or generate notifications.
create or replace function public.playbox_read(req jsonb) returns jsonb
language plpgsql security definer set search_path='' set lock_timeout='2s' as $$
declare op text:=req->>'action'; result jsonb; svc text;
begin
 if op is null or op not in ('sync','read') or octet_length(req::text)>2048 then
   return '{"error":"查询请求无效"}'; end if;
 if not exists(select from playbox_private.service_config where enabled) then return '{"error":"服务维护中"}'; end if;
 svc:=case when op='sync' then 'score' else 'party' end;
 if playbox_private.allow_request('read:'||left(md5(coalesce(req->>'ticket','')),3),240) then
   begin
     if op='read' then
       update playbox_private.seats set last_seen=clock_timestamp()
       where room=req->>'code' and ticket=(req->>'ticket')::uuid
         and last_seen<now()-interval '20 seconds';
     end if;
     result:=playbox_private.snapshot(req);
   exception when data_exception then result:='{"error":"查询参数无效"}'; end;
 else result:='{"limited":true,"error":"操作频繁，请稍后重试"}'; end if;
 insert into playbox_private.service_stats as st(day,service,operation,outcome)
 values(current_date,svc,op,case when result?'limited' then 'limited' when result?'error' then 'rejected' else 'ok' end)
 on conflict(day,service,operation,outcome) do update set calls=st.calls+1;
 return result;
end $$;
revoke all on function public.playbox_read(jsonb) from public;
grant execute on function public.playbox_read(jsonb) to anon,authenticated;
do $$ declare tab text; begin
 foreach tab in array array['service_config','score_state','score_cursor','room_access','rate_limits','service_stats','previous_rights','baseline'] loop
   execute format('alter table playbox_private.%I enable row level security',tab);
   execute format('revoke all on playbox_private.%I from public,anon,authenticated',tab);
 end loop;
end $$;
revoke all on function playbox_private.snapshot(jsonb),
 playbox_private.score_changed(),playbox_private.score_inserted(),playbox_private.prune(),
 playbox_private.allow_request(text,int,int) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
