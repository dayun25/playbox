-- Run ONLY after updating clients. This stage deliberately blocks legacy direct API access.
begin;
set local lock_timeout='5s';
do $$ declare tab text; begin
 if to_regprocedure('public.playbox_read(jsonb)') is null then raise exception '请先完成云函数接口升级'; end if;
 if not exists(select from playbox_private.service_config where enabled) then raise exception '请先执行 01'; end if;
 if exists(select from public.rooms r left join playbox_private.score_state s on s.code=r.room_code where s.code is null)
 or exists(select from public.score_events e left join playbox_private.score_cursor i on i.event_id=e.id where i.event_id is null)
 then raise exception '索引不完整，请核对 02'; end if;
 foreach tab in array array['rooms','score_events'] loop
   execute format('revoke all on public.%I from public,anon,authenticated',tab);
   execute format('drop policy if exists playbox_private_only on public.%I',tab);
   execute format('create policy playbox_private_only on public.%I as restrictive for all to anon,authenticated using(false) with check(false)',tab);
   if exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=tab) then
     execute format('alter publication supabase_realtime drop table public.%I',tab);
   end if;
 end loop;
 -- Keep the old endpoint during the rollout only. Never expose a second mutation path.
 if to_regprocedure('public.play_undercover(jsonb)') is not null then
   revoke all on function public.play_undercover(jsonb) from public,anon,authenticated;
 end if;
 if to_regprocedure('public.score_service(jsonb)') is not null then
   revoke all on function public.score_service(jsonb) from public,anon,authenticated;
 end if;
end $$;
update playbox_private.service_config set locked=true;
notify pgrst,'reload schema';
commit;
