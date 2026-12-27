-- Optional, read only, for the project owner. No names, room codes, IPs, scores or tickets.
select day,service,operation,
 sum(calls) as requests,
 coalesce(sum(calls) filter(where outcome='ok'),0) as ok,
 coalesce(sum(calls) filter(where outcome='limited'),0) as limited,
 coalesce(sum(calls) filter(where outcome in ('invalid','rejected')),0) as rejected,
 coalesce(sum(calls) filter(where outcome='error'),0) as internal_errors
 from playbox_private.service_stats where day>=current_date-29
 group by day,service,operation order by day desc,service,operation;
select enabled,locked,maintenance,next_run,
 (select coalesce(sum(calls),0) from playbox_private.service_stats
   where day>=current_date-29 and operation not in ('read','sync')) as edge_actions_30d,
 (select coalesce(sum(calls),0) from playbox_private.service_stats
   where day>=current_date-29 and operation in ('read','sync')) as direct_reads_30d,
 (select count(*) from playbox_private.score_state where not managed) as protected_score_rooms,
 (select count(*) from playbox_private.score_state where managed) as managed_score_rooms,
 (select count(*) from playbox_private.rooms where expires>now()) as active_undercover_rooms,
 (select count(*) from playbox_private.rate_limits) as limiter_buckets
 from playbox_private.service_config;

-- Owner-only operational summary. Counts are application requests, not a billing invoice.
select service,
 coalesce(sum(calls) filter(where operation in ('read','sync')),0) as reads,
 coalesce(sum(calls) filter(where operation not in ('read','sync')),0) as writes_and_other_actions,
 coalesce(sum(calls) filter(where outcome='limited'),0) as rate_limited,
 coalesce(sum(calls) filter(where outcome in ('rejected','invalid','error')),0) as failed
 from playbox_private.service_stats where day>=current_date-6 group by service;
select count(*) filter(where archived) as archived_scorebooks,
 count(*) filter(where not archived) as open_scorebooks from playbox_private.score_state;
