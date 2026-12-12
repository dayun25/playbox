-- Return to the original API and its original access rights. Does NOT delete data or private tables.
-- After 01B return to the old 01 service, keeping legacy cleanup paused.
-- After a full 01 restore original expiry rules if present.
begin;
set local lock_timeout='5s';
do $$ <<rollback_block>> declare b playbox_private.baseline; tab text; g record; begin
 if not exists(select from playbox_private.service_config where enabled) then return; end if;
 select * into strict b from playbox_private.baseline;
 update playbox_private.service_config set enabled=false,locked=false,maintenance=false;
 if exists(select from pg_extension where extname='pg_cron') then
   if exists(select from cron.job where jobname='playbox_v21_maintenance') then
      perform cron.unschedule('playbox_v21_maintenance');
   end if;
 end if;
 foreach tab in array array['rooms','score_events'] loop
   execute format('drop policy if exists playbox_private_only on public.%I',tab);
   for g in select * from playbox_private.previous_rights p where p.tab=rollback_block.tab loop
     execute format('grant %s on public.%I to %s',g.privilege,tab,case when g.who='PUBLIC' then 'public' else quote_ident(g.who) end);
   end loop;
   if tab=any(b.published) and not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=tab) then
     execute format('alter publication supabase_realtime add table public.%I',tab);
   end if;
 end loop;
 if to_regprocedure('playbox_private.play_undercover(jsonb)') is not null
 and to_regprocedure('public.score_service(jsonb)') is not null then
   update playbox_private.service_config set enabled=true;
   grant execute on function public.play_undercover(jsonb),public.score_service(jsonb) to anon,authenticated;
   revoke all on function public.playbox_read(jsonb) from public,anon,authenticated;
   return;
 end if;
 if exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='playbox_signals') then
   alter publication supabase_realtime drop table public.playbox_signals;
 end if;
 revoke all on public.playbox_signals from public,anon,authenticated;
 drop trigger if exists score_inserted on public.score_events;
 drop trigger if exists score_changed on public.rooms;
 if b.had_touch then
   create trigger trg_score_events_touch_room after insert on public.score_events for each row execute function public.touch_room_updated_at();
 end if;
 drop function public.cleanup_expired_rooms(integer);
 if b.had_cleanup then alter function playbox_private.cleanup_expired_rooms(integer) set schema public; end if;
 if to_regprocedure('public.play_undercover(jsonb)') is not null then
   grant execute on function public.play_undercover(jsonb) to anon,authenticated;
 end if;
 revoke all on function public.playbox_read(jsonb) from public,anon,authenticated;
end $$;
notify pgrst,'reload schema';
commit;
