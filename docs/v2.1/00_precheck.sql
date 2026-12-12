-- Read only. Save these results and a database backup before 01.
select current_user, current_setting('server_version') as postgres,
  to_regclass('public.rooms') as scoreboard, to_regclass('public.score_events') as events,
  to_regprocedure('public.play_undercover(jsonb)') as undercover,
  to_regprocedure('public.cleanup_expired_rooms(integer)') as legacy_cleanup,
  exists(select from pg_extension where extname='pg_cron') as cron,
  exists(select from pg_publication where pubname='supabase_realtime') as realtime;
select schemaname,tablename,policyname,roles,cmd,qual,with_check from pg_policies
 where schemaname='public' and tablename in ('rooms','score_events');
select (select count(*) from public.rooms) as rooms,
       (select count(*) from public.score_events) as events,
       (select count(*) from public.rooms where jsonb_array_length(players)>12) as large_rooms,
       (select count(*) from public.score_events where octet_length(payload::text)>4096) as large_events,
       (select count(*) from public.rooms where room_code !~ '^[A-Z0-9]{4,12}$') as nonstandard_codes;
