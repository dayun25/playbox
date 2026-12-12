-- Owner only. All missing_* counts must be zero. Baseline counts are informational.
select b.rooms as original_rooms,b.events as original_events,
 (select count(*) from public.rooms) as current_rooms,
 (select count(*) from public.score_events) as current_events,
 (select count(*) from public.rooms r left join playbox_private.score_state s on s.code=r.room_code where s.code is null) as missing_rooms,
 (select count(*) from public.score_events e left join playbox_private.score_cursor i on i.event_id=e.id and i.code=e.room_code where i.event_id is null) as missing_events,
 (select count(*) from playbox_private.score_state where not managed) as protected_rooms,
 enabled,locked,maintenance,
 has_table_privilege('anon','public.rooms','SELECT') as legacy_read,
 has_function_privilege('anon','public.playbox_read(jsonb)','EXECUTE') as api,
 coalesce(has_function_privilege('anon',to_regprocedure('public.score_service(jsonb)'),'EXECUTE'),false) as legacy_score_api,
 coalesce(has_function_privilege('anon',to_regprocedure('public.play_undercover(jsonb)'),'EXECUTE'),false) as legacy_undercover_api,
 has_function_privilege('anon','public.cleanup_expired_rooms(integer)','EXECUTE') as legacy_cleanup
 from playbox_private.baseline b cross join playbox_private.service_config;
