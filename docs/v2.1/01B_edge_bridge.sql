-- ONLY for an existing installation of the original 01_security_upgrade.sql.
-- Additive and repeatable: no row updates, maintenance changes or legacy permission changes.
begin;
set local lock_timeout='5s';
do $$ begin
 if to_regprocedure('public.score_service(jsonb)') is null
 or to_regprocedure('playbox_private.play_undercover(jsonb)') is null
 or to_regprocedure('playbox_private.allow_request(text,integer,integer)') is null
 or to_regclass('playbox_private.score_cursor') is null then
   raise exception '未识别到旧版 01，请先核对项目和升级进度，不要执行后续脚本';
 end if;
 if not exists(select from playbox_private.service_config where enabled) then
   raise exception '原服务未启用，请先核对升级状态';
 end if;
end $$;
-- Undercover profile extension
alter table playbox_private.rooms add column if not exists game_mode text not null default 'classic'
  check (game_mode in ('classic','informed','blank'));
alter table playbox_private.seats add column if not exists avatar text not null default '';
alter table playbox_private.rooms
  add column if not exists extra_spies uuid[] not null default '{}',
  add column if not exists reveal_votes boolean not null default false,
  add column if not exists vote_history jsonb not null default '[]'::jsonb;

-- Projection only. No dealing, scoring, membership changes or voting via the Data API.
create or replace function playbox_private.snapshot(req jsonb) returns jsonb
language plpgsql stable set search_path=pg_catalog,playbox_private,pg_temp as $$
declare
 c text:=req->>'code'; token uuid:=(req->>'ticket')::uuid; result jsonb;
 a room_access; r public.rooms; s score_state; data jsonb; last_cursor bigint;
 old_cursor bigint:=coalesce((req->>'after')::bigint,0);
begin
 if token is null then return '{"error":"缺少房间凭证"}'; end if;
 if req->>'action'='read' then
  -- Read the entire view in one snapshot. Polling does not lock the room.
  select jsonb_build_object(
    'code',c,'phase',g.phase,'turn',g.turn,'notice',g.notice,'winner',g.winner,
    'me',caller.id,'ticket',caller.ticket,'mode',g.game_mode,
    'revealVotes',g.reveal_votes,'voteHistory',g.vote_history,
    'spyCount',1+cardinality(g.extra_spies),
    'myRole',case when g.phase='playing' and g.game_mode='informed' then
      case when caller.id=g.spy or caller.id=any(g.extra_spies) then 'spy' else 'civilian' end end,
    'word',case when caller.id=g.spy or caller.id=any(g.extra_spies) then g.odd_word else g.common_word end,
    'players',(
      select jsonb_agg(jsonb_build_object(
        'id',p.id,'name',p.name,'avatar',p.avatar,'host',p.host,'alive',p.alive,'voted',p.vote is not null,
        'word',case when g.phase='finished' then
          case when p.id=g.spy or p.id=any(g.extra_spies) then g.odd_word else g.common_word end end,
        'spy',case when g.phase='finished' then p.id=g.spy or p.id=any(g.extra_spies) end
      ) order by p.joined,p.id)
      from playbox_private.seats p where p.room=g.code
    )
  ) into result
  from playbox_private.rooms g
  join playbox_private.seats caller on caller.room=g.code and caller.ticket=token
  where g.code=c and g.expires>now();

   if result is not null then
     if req->>'etag'=md5(result::text) then return '{"unchanged":true}'; end if;
     return result||jsonb_build_object('etag',md5(result::text));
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
 if req->>'version'=s.version::text then return '{"unchanged":true}'; end if;
 select * into r from public.rooms where room_code=c;
 data:='[]'; last_cursor:=old_cursor;
 if not (req?'skipEvents') then
   select coalesce(jsonb_agg(b.payload order by b.seq),'[]'),coalesce(max(b.seq),old_cursor)
   into data,last_cursor from (select ix.seq,e.payload from score_cursor ix
    join public.score_events e on e.id=ix.event_id where ix.code=c and ix.seq>old_cursor order by ix.seq limit 100) b;
 end if;
 return jsonb_build_object('ticket',a.ticket,'accessId',a.access_id,'host',a.is_host,'memberId',a.player_id,'signal',s.signal,
    'version',s.version,'cursor',last_cursor,'more',jsonb_array_length(data)=100,'events',data,
    'meta',jsonb_build_object('roomCode',c,'players',r.players,'title',r.title,'quickSteps',r.quick_steps,
      'initialScore',r.initial_score,'hostClientId',r.host_client_id,'updatedAt',r.updated_at));
end $$;


-- Rate counters and daily aggregates are the only writes on the poll path.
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
revoke all on function playbox_private.snapshot(jsonb) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
